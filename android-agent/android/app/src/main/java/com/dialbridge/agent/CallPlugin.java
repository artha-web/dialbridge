package com.dialbridge.agent;

import android.Manifest;
import android.app.Activity;
import android.app.role.RoleManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.telecom.PhoneAccountHandle;
import android.telecom.TelecomManager;
import android.telephony.SmsManager;
import android.telephony.TelephonyManager;
import android.widget.Toast;

import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.util.ArrayList;
import java.util.List;

/**
 * DialBridge native bridge.
 * Places and ends real calls, sends SMS and plays audio into the voice call stream.
 * Only works on the owner's own phone with the owner's own SIM.
 */
@CapacitorPlugin(
        name = "CallPlugin",
        permissions = {
                @Permission(alias = "callPhone", strings = {Manifest.permission.CALL_PHONE}),
                @Permission(alias = "sendSms", strings = {Manifest.permission.SEND_SMS})
        }
)
public class CallPlugin extends Plugin {

    private static final String E164_REGEX = "^\\+[1-9]\\d{7,14}$";
    private static final int PERMISSION_REQUEST_CODE = 9100;
    private static final int DIALER_ROLE_REQUEST_CODE = 9101;

    private MediaPlayer mediaPlayer = null;
    private boolean outgoingActive = false;
    private boolean incomingRinging = false;
    private boolean receiverRegistered = false;

    private final BroadcastReceiver phoneStateReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (intent == null || !TelephonyManager.ACTION_PHONE_STATE_CHANGED.equals(intent.getAction())) {
                return;
            }
            String state = intent.getStringExtra(TelephonyManager.EXTRA_STATE);
            String number = intent.getStringExtra(TelephonyManager.EXTRA_INCOMING_NUMBER);
            String jsState = null;

            if (TelephonyManager.EXTRA_STATE_RINGING.equals(state)) {
                jsState = "RINGING";
                incomingRinging = true;
                outgoingActive = false;
            } else if (TelephonyManager.EXTRA_STATE_OFFHOOK.equals(state)) {
                jsState = "OFFHOOK";
            } else if (TelephonyManager.EXTRA_STATE_IDLE.equals(state)) {
                jsState = "IDLE";
                incomingRinging = false;
                outgoingActive = false;
                releasePlayer();
                restoreAudioMode();
            }
            if (jsState == null) {
                return;
            }

            JSObject data = new JSObject();
            data.put("state", jsState);
            data.put("number", number);
            data.put("incoming", "RINGING".equals(jsState) || (incomingRinging && !outgoingActive));
            notifyListeners("callState", data);
        }
    };

    @Override
    public void load() {
        super.load();
        try {
            IntentFilter filter = new IntentFilter(TelephonyManager.ACTION_PHONE_STATE_CHANGED);
            ContextCompat.registerReceiver(getContext(), phoneStateReceiver, filter, ContextCompat.RECEIVER_NOT_EXPORTED);
            receiverRegistered = true;
        } catch (Exception e) {
            receiverRegistered = false;
        }
    }

    @Override
    protected void handleOnDestroy() {
        releasePlayer();
        if (receiverRegistered) {
            try {
                getContext().unregisterReceiver(phoneStateReceiver);
            } catch (Exception ignored) {
                // Receiver was already unregistered.
            }
            receiverRegistered = false;
        }
        super.handleOnDestroy();
    }

    // ---------------------------------------------------------------------
    // Calls
    // ---------------------------------------------------------------------

    @PluginMethod
    public void makeCall(PluginCall call) {
        if (getPermissionState("callPhone") != PermissionState.GRANTED) {
            requestPermissionForAlias("callPhone", call, "callPhonePermissionCallback");
            return;
        }
        doMakeCall(call);
    }

    @PermissionCallback
    private void callPhonePermissionCallback(PluginCall call) {
        if (getPermissionState("callPhone") == PermissionState.GRANTED) {
            doMakeCall(call);
        } else {
            call.reject("CALL_PHONE permission is required to place calls");
        }
    }

    private void doMakeCall(PluginCall call) {
        String number = call.getString("number");
        int simSlot = call.getInt("simSlot", 1);
        if (number == null || !number.matches(E164_REGEX)) {
            call.reject("Invalid phone number. Use E.164 format.");
            return;
        }
        Uri uri = Uri.parse("tel:" + Uri.encode(number));
        boolean placed = false;

        // Only the default dialer may pick a SIM through TelecomManager.
        if (isDefaultDialer()) {
            try {
                TelecomManager telecomManager = (TelecomManager) getContext().getSystemService(Context.TELECOM_SERVICE);
                if (telecomManager != null) {
                    List<PhoneAccountHandle> accounts = telecomManager.getCallCapablePhoneAccounts();
                    if (accounts != null && !accounts.isEmpty()) {
                        int index = Math.min(Math.max(simSlot - 1, 0), accounts.size() - 1);
                        Bundle extras = new Bundle();
                        extras.putParcelable(TelecomManager.EXTRA_PHONE_ACCOUNT_HANDLE, accounts.get(index));
                        telecomManager.placeCall(uri, extras);
                        placed = true;
                    }
                }
            } catch (Exception e) {
                placed = false;
            }
        }

        if (!placed) {
            try {
                outgoingActive = true;
                Intent intent = new Intent(Intent.ACTION_CALL, uri);
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(intent);
            } catch (Exception e) {
                outgoingActive = false;
                call.reject("Could not start the call: " + e.getMessage());
                return;
            }
        } else {
            outgoingActive = true;
        }
        call.resolve();
    }

    @PluginMethod
    public void endCall(PluginCall call) {
        JSObject result = new JSObject();
        try {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P || !isDefaultDialer()) {
                Toast.makeText(getContext(), "Set as Default Phone App to auto-end", Toast.LENGTH_LONG).show();
                result.put("ok", false);
                result.put("message", "Set as Default Phone App to auto-end");
                call.resolve(result);
                return;
            }
            TelecomManager telecomManager = (TelecomManager) getContext().getSystemService(Context.TELECOM_SERVICE);
            boolean ended = telecomManager != null && telecomManager.endCall();
            result.put("ok", ended);
            if (!ended) {
                result.put("message", "Android did not end the call");
            }
            call.resolve(result);
        } catch (Exception e) {
            result.put("ok", false);
            result.put("message", "Set as Default Phone App to auto-end");
            call.resolve(result);
        }
    }

    @PluginMethod
    public void answerCall(PluginCall call) {
        try {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) {
                call.reject("Answering from the dashboard needs Android 6 or newer");
                return;
            }
            if (!isDefaultDialer()) {
                Toast.makeText(getContext(), "Set as Default Phone App to answer from the dashboard", Toast.LENGTH_LONG).show();
                call.reject("Set as Default Phone App to answer from the dashboard");
                return;
            }
            TelecomManager telecomManager = (TelecomManager) getContext().getSystemService(Context.TELECOM_SERVICE);
            if (telecomManager == null) {
                call.reject("Telecom service is not available");
                return;
            }
            telecomManager.acceptRingingCall();
            call.resolve();
        } catch (Exception e) {
            call.reject("Could not answer the call: " + e.getMessage());
        }
    }

    // ---------------------------------------------------------------------
    // SMS
    // ---------------------------------------------------------------------

    @PluginMethod
    public void sendSms(PluginCall call) {
        if (getPermissionState("sendSms") != PermissionState.GRANTED) {
            requestPermissionForAlias("sendSms", call, "sendSmsPermissionCallback");
            return;
        }
        doSendSms(call);
    }

    @PermissionCallback
    private void sendSmsPermissionCallback(PluginCall call) {
        if (getPermissionState("sendSms") == PermissionState.GRANTED) {
            doSendSms(call);
        } else {
            call.reject("SEND_SMS permission is required to send SMS");
        }
    }

    private void doSendSms(PluginCall call) {
        String to = call.getString("to");
        String message = call.getString("message");
        if (to == null || !to.matches(E164_REGEX)) {
            call.reject("Invalid phone number. Use E.164 format.");
            return;
        }
        if (message == null || message.isEmpty()) {
            call.reject("Message is empty");
            return;
        }
        try {
            SmsManager smsManager = SmsManager.getDefault();
            ArrayList<String> parts = smsManager.divideMessage(message);
            smsManager.sendMultipartTextMessage(to, null, parts, null, null);
            call.resolve();
        } catch (Exception e) {
            call.reject("SMS failed: " + e.getMessage());
        }
    }

    // ---------------------------------------------------------------------
    // In-call audio
    // ---------------------------------------------------------------------

    @PluginMethod
    @SuppressWarnings("deprecation")
    public void playAudioInCall(PluginCall call) {
        String url = call.getString("url");
        String route = call.getString("route", "phone_speaker");
        if (url == null || url.isEmpty()) {
            call.reject("Missing audio URL");
            return;
        }
        try {
            releasePlayer();
            AudioManager audioManager = (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
            if (audioManager != null) {
                audioManager.setMode(AudioManager.MODE_IN_COMMUNICATION);
                try {
                    audioManager.setSpeakerphoneOn("phone_speaker".equals(route));
                } catch (Exception ignored) {
                    // Some devices block speaker changes without MODIFY_AUDIO_SETTINGS.
                }
            }
            MediaPlayer player = new MediaPlayer();
            mediaPlayer = player;
            // Route playback into the voice call stream.
            player.setAudioStreamType(AudioManager.STREAM_VOICE_CALL);
            player.setDataSource(url);
            player.setOnPreparedListener(MediaPlayer::start);
            player.setOnCompletionListener(mp -> releasePlayer());
            player.setOnErrorListener((mp, what, extra) -> {
                releasePlayer();
                return true;
            });
            player.prepareAsync();
            call.resolve();
        } catch (Exception e) {
            releasePlayer();
            call.reject("Could not play audio: " + e.getMessage());
        }
    }

    @PluginMethod
    public void stopAudio(PluginCall call) {
        releasePlayer();
        call.resolve();
    }

    private void releasePlayer() {
        MediaPlayer player = mediaPlayer;
        mediaPlayer = null;
        if (player != null) {
            try {
                if (player.isPlaying()) {
                    player.stop();
                }
            } catch (Exception ignored) {
                // Player already stopped.
            }
            try {
                player.release();
            } catch (Exception ignored) {
                // Player already released.
            }
        }
    }

    private void restoreAudioMode() {
        try {
            AudioManager audioManager = (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
            if (audioManager != null) {
                audioManager.setSpeakerphoneOn(false);
                audioManager.setMode(AudioManager.MODE_NORMAL);
            }
        } catch (Exception ignored) {
            // Best effort.
        }
    }

    // ---------------------------------------------------------------------
    // Device and permission info
    // ---------------------------------------------------------------------

    @PluginMethod
    @SuppressWarnings("deprecation")
    public void getDeviceInfo(PluginCall call) {
        JSObject info = new JSObject();
        boolean dialer = isDefaultDialer();
        info.put("model", Build.MODEL);
        info.put("manufacturer", Build.MANUFACTURER);
        info.put("androidVersion", Build.VERSION.RELEASE);
        info.put("sdkInt", Build.VERSION.SDK_INT);
        info.put("isDefaultDialer", dialer);
        info.put("dialerRole", dialer ? "Default" : "Not Default");

        int simCount = 0;
        try {
            if (hasGrantedPermission(Manifest.permission.READ_PHONE_STATE)) {
                TelephonyManager telephonyManager = (TelephonyManager) getContext().getSystemService(Context.TELEPHONY_SERVICE);
                if (telephonyManager != null) {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                        simCount = telephonyManager.getActiveModemCount();
                    } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                        simCount = telephonyManager.getPhoneCount();
                    } else {
                        // getPhoneCount() exists from Android 6. The minimum SDK is 22.
                        simCount = 1;
                    }
                }
            }
        } catch (Exception ignored) {
            simCount = 0;
        }
        info.put("simCount", simCount);
        call.resolve(info);
    }

    @PluginMethod
    public void getPermissionStatus(PluginCall call) {
        JSObject status = new JSObject();
        status.put("callPhone", hasGrantedPermission(Manifest.permission.CALL_PHONE));
        status.put("readPhoneState", hasGrantedPermission(Manifest.permission.READ_PHONE_STATE));
        status.put("readCallLog", hasGrantedPermission(Manifest.permission.READ_CALL_LOG));
        status.put("postNotifications", Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU
                || hasGrantedPermission(Manifest.permission.POST_NOTIFICATIONS));
        status.put("defaultDialer", isDefaultDialer());
        call.resolve(status);
    }

    @PluginMethod
    public void requestPermission(PluginCall call) {
        String name = call.getString("name", "");
        if ("defaultDialer".equals(name)) {
            requestDefaultDialer(call);
            return;
        }
        String permission;
        switch (name) {
            case "callPhone":
                permission = Manifest.permission.CALL_PHONE;
                break;
            case "readPhoneState":
                permission = Manifest.permission.READ_PHONE_STATE;
                break;
            case "readCallLog":
                permission = Manifest.permission.READ_CALL_LOG;
                break;
            case "postNotifications":
                permission = Manifest.permission.POST_NOTIFICATIONS;
                break;
            case "sendSms":
                permission = Manifest.permission.SEND_SMS;
                break;
            default:
                call.reject("Unknown permission: " + name);
                return;
        }
        Activity activity = getActivity();
        if (activity == null) {
            call.reject("No active activity");
            return;
        }
        ActivityCompat.requestPermissions(activity, new String[]{permission}, PERMISSION_REQUEST_CODE);
        call.resolve();
    }

    @PluginMethod
    public void requestDefaultDialer(PluginCall call) {
        try {
            Activity activity = getActivity();
            if (activity == null) {
                call.reject("No active activity");
                return;
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                RoleManager roleManager = (RoleManager) getContext().getSystemService(Context.ROLE_SERVICE);
                if (roleManager != null
                        && roleManager.isRoleAvailable(RoleManager.ROLE_DIALER)
                        && !roleManager.isRoleHeld(RoleManager.ROLE_DIALER)) {
                    Intent intent = roleManager.createRequestRoleIntent(RoleManager.ROLE_DIALER);
                    activity.startActivityForResult(intent, DIALER_ROLE_REQUEST_CODE);
                    call.resolve();
                    return;
                }
            }
            Intent intent = new Intent(TelecomManager.ACTION_CHANGE_DEFAULT_DIALER);
            intent.putExtra(TelecomManager.EXTRA_CHANGE_DEFAULT_DIALER_PACKAGE_NAME, getContext().getPackageName());
            activity.startActivity(intent);
            call.resolve();
        } catch (Exception e) {
            call.reject("Could not open the default Phone app prompt: " + e.getMessage());
        }
    }

    // ---------------------------------------------------------------------
    // Foreground service
    // ---------------------------------------------------------------------

    @PluginMethod
    public void startBridgeService(PluginCall call) {
        try {
            Intent intent = new Intent(getContext(), BridgeService.class);
            ContextCompat.startForegroundService(getContext(), intent);
            call.resolve();
        } catch (Exception e) {
            call.reject("Could not start the foreground service: " + e.getMessage());
        }
    }

    // ---------------------------------------------------------------------
    // Helpers
    // ---------------------------------------------------------------------

    private boolean hasGrantedPermission(String permission) {
        return ContextCompat.checkSelfPermission(getContext(), permission) == PackageManager.PERMISSION_GRANTED;
    }

    private boolean isDefaultDialer() {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                TelecomManager telecomManager = (TelecomManager) getContext().getSystemService(Context.TELECOM_SERVICE);
                if (telecomManager == null) {
                    return false;
                }
                String packageName = telecomManager.getDefaultDialerPackage();
                return getContext().getPackageName().equals(packageName);
            }
        } catch (Exception ignored) {
            return false;
        }
        return false;
    }
}
