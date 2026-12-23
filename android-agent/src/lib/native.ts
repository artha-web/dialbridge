import { Capacitor, registerPlugin, type PluginListenerHandle } from "@capacitor/core";
import { Device as CapDevice } from "@capacitor/device";
import { Network } from "@capacitor/network";
import { Preferences } from "@capacitor/preferences";
import type { DeviceInfo, PermissionStatus } from "./types";

export interface CallStateEvent {
  state: "RINGING" | "OFFHOOK" | "IDLE";
  number: string | null;
  incoming?: boolean;
}

export interface CallPluginInterface {
  makeCall(options: { number: string; simSlot?: number }): Promise<void>;
  endCall(): Promise<{ ok: boolean; message?: string }>;
  answerCall(): Promise<void>;
  sendSms(options: { to: string; message: string }): Promise<void>;
  playAudioInCall(options: { url: string; route?: string }): Promise<void>;
  stopAudio(): Promise<void>;
  getDeviceInfo(): Promise<DeviceInfo>;
  getPermissionStatus(): Promise<PermissionStatus>;
  requestPermission(options: { name: string }): Promise<void>;
  requestDefaultDialer(): Promise<void>;
  startBridgeService(): Promise<void>;
  addListener(eventName: "callState", listener: (data: CallStateEvent) => void): Promise<PluginListenerHandle>;
}

export const isNative = Capacitor.isNativePlatform();

// ---------------------------------------------------------------------------
// Browser preview fallback. It never places a real call; it only simulates the
// call state events so the UI and the server queue flow can be tested in a browser.
// ---------------------------------------------------------------------------
const mockListeners: Array<(event: CallStateEvent) => void> = [];
let mockActive = false;
let mockIncomingTimer: ReturnType<typeof setTimeout> | null = null;

function emitMock(event: CallStateEvent): void {
  mockListeners.forEach((listener) => listener(event));
}

const browserFallback: CallPluginInterface = {
  async makeCall() {
    if (mockActive) throw new Error("A call is already active");
    mockActive = true;
    setTimeout(() => {
      if (mockActive) emitMock({ state: "OFFHOOK", number: null, incoming: false });
    }, 800);
  },
  async endCall() {
    if (mockIncomingTimer) {
      clearTimeout(mockIncomingTimer);
      mockIncomingTimer = null;
    }
    if (mockActive) {
      mockActive = false;
      emitMock({ state: "IDLE", number: null });
    }
    return { ok: true };
  },
  async answerCall() {
    if (mockIncomingTimer) {
      clearTimeout(mockIncomingTimer);
      mockIncomingTimer = null;
    }
    mockActive = true;
    setTimeout(() => emitMock({ state: "OFFHOOK", number: null, incoming: true }), 150);
  },
  async sendSms() {
    // No-op in the browser preview.
  },
  async playAudioInCall() {
    // No-op in the browser preview.
  },
  async stopAudio() {
    // No-op in the browser preview.
  },
  async getDeviceInfo() {
    return {
      model: "Browser Preview",
      manufacturer: "Web",
      androidVersion: "Web preview (no real calls)",
      sdkInt: 0,
      isDefaultDialer: true,
      dialerRole: "Default",
      simCount: 2,
    };
  },
  async getPermissionStatus() {
    return {
      callPhone: true,
      readPhoneState: true,
      readCallLog: true,
      postNotifications: true,
      defaultDialer: true,
    };
  },
  async requestPermission() {
    // No-op in the browser preview.
  },
  async requestDefaultDialer() {
    // No-op in the browser preview.
  },
  async startBridgeService() {
    // No-op in the browser preview.
  },
  async addListener(_eventName, listener) {
    mockListeners.push(listener);
    return {
      remove: async () => {
        const index = mockListeners.indexOf(listener);
        if (index >= 0) mockListeners.splice(index, 1);
      },
    };
  },
};

const nativePlugin = registerPlugin<CallPluginInterface>("CallPlugin");

export const Call: CallPluginInterface = isNative ? nativePlugin : browserFallback;

export { CapDevice, Network, Preferences };

export async function batteryPercent(): Promise<number> {
  try {
    const info = await CapDevice.getBatteryInfo();
    if (typeof info.batteryLevel === "number") {
      return Math.min(100, Math.max(0, Math.round(info.batteryLevel * 100)));
    }
  } catch {
    // fall through
  }
  return 0;
}
