import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, CheckCircle2, RefreshCw, XCircle } from "lucide-react";
import { Call } from "../lib/native";
import type { BridgeSettings, DeviceInfo, PermissionStatus } from "../lib/types";

interface Props {
  settings: BridgeSettings;
  onChangeSettings: (settings: BridgeSettings) => void;
  onBack: () => void;
}

interface PermissionItem {
  key: keyof PermissionStatus;
  label: string;
  requestName: string;
  description: string;
}

const PERMISSIONS: PermissionItem[] = [
  { key: "callPhone", label: "CALL_PHONE", requestName: "callPhone", description: "Place calls from your SIM" },
  { key: "readPhoneState", label: "READ_PHONE_STATE", requestName: "readPhoneState", description: "Detect call state (ringing, off-hook, idle)" },
  { key: "readCallLog", label: "READ_CALL_LOG", requestName: "readCallLog", description: "Read the incoming caller number" },
  { key: "postNotifications", label: "POST_NOTIFICATIONS", requestName: "postNotifications", description: "Show the DialBridge service notification" },
  { key: "readCallLog", label: "FOREGROUND_SERVICE", requestName: "", description: "Declared in AndroidManifest.xml (no runtime prompt)" },
  { key: "defaultDialer", label: "Set as Default Dialer", requestName: "defaultDialer", description: "Auto-end and answer calls from the dashboard" },
];

export default function SettingsScreen({ settings, onChangeSettings, onBack }: Props) {
  const [perms, setPerms] = useState<PermissionStatus | null>(null);
  const [info, setInfo] = useState<DeviceInfo | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const [p, i] = await Promise.all([Call.getPermissionStatus(), Call.getDeviceInfo()]);
      setPerms(p);
      setInfo(i);
    } catch {
      // Keep the last known state if the plugin is unavailable.
    }
  }, []);

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(), 2500);
    return () => clearInterval(timer);
  }, [refresh]);

  async function fixPermission(item: PermissionItem) {
    setBusyKey(item.label);
    try {
      if (item.requestName === "defaultDialer") {
        await Call.requestDefaultDialer();
      } else if (item.requestName) {
        await Call.requestPermission({ name: item.requestName });
      }
      await refresh();
    } catch {
      // Refresh will show the real state.
    } finally {
      setBusyKey(null);
    }
  }

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-md flex-col px-5 py-7">
      <div className="mb-5 flex items-center gap-3">
        <button
          type="button"
          onClick={onBack}
          className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800"
          aria-label="Back"
        >
          <ArrowLeft className="h-4 w-4" />
        </button>
        <div>
          <h1 className="text-xl font-bold text-white">Settings</h1>
          <p className="text-xs text-slate-400">Permissions and audio behaviour</p>
        </div>
      </div>

      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
        <div className="mb-3 flex items-center justify-between">
          <span className="text-xs font-semibold uppercase tracking-wide text-slate-400">Permissions</span>
          <button
            type="button"
            onClick={() => void refresh()}
            className="flex items-center gap-1 text-[11px] font-medium text-violet-300 hover:text-violet-200"
          >
            <RefreshCw className="h-3 w-3" />
            Refresh
          </button>
        </div>
        <div className="space-y-2">
          {PERMISSIONS.map((item) => {
            const granted = perms ? perms[item.key] : false;
            return (
              <div
                key={item.label}
                className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950 p-2.5"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-100">
                    {granted ? (
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                    ) : (
                      <XCircle className="h-3.5 w-3.5 shrink-0 text-red-400" />
                    )}
                    <span className="truncate">{item.label}</span>
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500">{item.description}</div>
                </div>
                {!granted && item.requestName ? (
                  <button
                    type="button"
                    onClick={() => void fixPermission(item)}
                    disabled={busyKey === item.label}
                    className="shrink-0 rounded-md bg-violet-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-violet-500 disabled:opacity-60"
                  >
                    {busyKey === item.label ? "..." : "Fix"}
                  </button>
                ) : (
                  <span className={`shrink-0 text-[11px] font-medium ${granted ? "text-emerald-400" : "text-slate-500"}`}>
                    {granted ? "OK" : "Manifest"}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <div className="mt-4 space-y-4 rounded-xl border border-slate-800 bg-slate-900/70 p-4">
        <div className="text-xs font-semibold uppercase tracking-wide text-slate-400">Call Audio</div>

        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="text-sm font-medium text-white">Auto-Play Audio</div>
            <div className="text-[11px] text-slate-500">Play the dashboard audio when the call connects</div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={settings.autoPlayAudio}
            onClick={() => onChangeSettings({ ...settings, autoPlayAudio: !settings.autoPlayAudio })}
            className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${
              settings.autoPlayAudio ? "bg-violet-600" : "bg-slate-700"
            }`}
          >
            <span
              className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all ${
                settings.autoPlayAudio ? "left-[22px]" : "left-0.5"
              }`}
            />
          </button>
        </div>

        <div>
          <div className="flex items-center justify-between text-sm">
            <span className="font-medium text-white">Play Delay</span>
            <span className="font-mono text-violet-300">{settings.playDelaySec}s</span>
          </div>
          <input
            type="range"
            min={0}
            max={10}
            step={1}
            value={settings.playDelaySec}
            onChange={(e) => onChangeSettings({ ...settings, playDelaySec: Number(e.target.value) })}
            className="mt-2 w-full"
          />
          <div className="flex justify-between text-[10px] text-slate-500">
            <span>0s</span>
            <span>10s</span>
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between text-sm">
            <span className="font-medium text-white">Auto-Cut</span>
            <span className="font-mono text-violet-300">{settings.autoCutSec}s</span>
          </div>
          <input
            type="range"
            min={5}
            max={60}
            step={1}
            value={settings.autoCutSec}
            onChange={(e) => onChangeSettings({ ...settings, autoCutSec: Number(e.target.value) })}
            className="mt-2 w-full"
          />
          <div className="flex justify-between text-[10px] text-slate-500">
            <span>5s</span>
            <span>60s</span>
          </div>
        </div>

        <p className="text-[11px] text-slate-500">
          The server can send its own timing with each call; those values win for that call. Minimum gap between calls is
          30 seconds and cannot be lowered.
        </p>
      </div>

      {info ? (
        <p className="mt-4 text-center text-[11px] text-slate-500">
          {info.manufacturer} {info.model} - Android {info.androidVersion || "unknown"}
          {info.sdkInt ? ` (API ${info.sdkInt})` : ""}
        </p>
      ) : null}

      <p className="mt-5 text-center text-xs text-slate-400">
        Only dial contacts who gave consent. Respect TRAI DND / local laws.
      </p>
    </div>
  );
}
