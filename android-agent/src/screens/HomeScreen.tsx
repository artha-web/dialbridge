import { useEffect, useRef } from "react";
import { CheckCircle2, Settings as SettingsIcon, ShieldCheck, Trash2, Unplug, Wifi, WifiOff } from "lucide-react";
import type { BridgeConfig, BridgeStatus, DeviceInfo, LogEntry } from "../lib/types";
import { Call } from "../lib/native";

interface Props {
  config: BridgeConfig;
  status: BridgeStatus;
  logs: LogEntry[];
  callLabel: string;
  battery: number;
  deviceInfo: DeviceInfo | null;
  onClearLogs: () => void;
  onOpenSettings: () => void;
  onDisconnect: () => void;
}

function timeLabel(at: number): string {
  const d = new Date(at);
  return [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, "0")).join(":");
}

export default function HomeScreen({
  config,
  status,
  logs,
  callLabel,
  battery,
  deviceInfo,
  onClearLogs,
  onOpenSettings,
  onDisconnect,
}: Props) {
  const logRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [logs]);

  const connected = status === "connected";
  const defaultDialer = deviceInfo?.isDefaultDialer ?? false;

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-md flex-col px-5 py-7">
      <div className="mb-5 flex items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-white">
            {connected ? "Bridge Successful - Connected" : status === "connecting" ? "Connecting..." : "Bridge Disconnected"}
          </h1>
          <p className="mt-1 text-xs text-slate-400">
            {config.deviceName} - {config.serverUrl}
          </p>
        </div>
        <span
          className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold ${
            connected
              ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
              : "border-red-500/40 bg-red-500/10 text-red-300"
          }`}
        >
          {connected ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
          {connected ? "Online" : status === "connecting" ? "Waiting" : "Offline"}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
          <div className="text-[11px] uppercase tracking-wide text-slate-500">Room</div>
          <div className="mt-1 font-mono text-base tracking-widest text-white">{config.roomId}</div>
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
          <div className="text-[11px] uppercase tracking-wide text-slate-500">SIMs</div>
          <div className="mt-1 text-base text-white">SIM 1 / SIM 2</div>
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
          <div className="text-[11px] uppercase tracking-wide text-slate-500">Battery</div>
          <div className="mt-1 text-base text-white">{battery}%</div>
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
          <div className="text-[11px] uppercase tracking-wide text-slate-500">Default Dialer</div>
          <div className={`mt-1 flex items-center gap-1.5 text-base ${defaultDialer ? "text-emerald-300" : "text-amber-300"}`}>
            {defaultDialer ? <CheckCircle2 className="h-4 w-4" /> : null}
            {String(defaultDialer)}
          </div>
        </div>
      </div>

      <div className="mt-4 rounded-xl border border-violet-500/30 bg-violet-500/10 p-4">
        <div className="text-[11px] uppercase tracking-wide text-violet-300">Current Call</div>
        <div className="mt-1 text-base font-semibold text-white">{callLabel}</div>
        <p className="mt-1 text-[11px] text-slate-400">
          One call at a time. Minimum 30 seconds between calls. Maximum 100 calls per session.
        </p>
      </div>

      {!defaultDialer && deviceInfo ? (
        <button
          type="button"
          onClick={() => void Call.requestDefaultDialer().catch(() => undefined)}
          className="mt-4 flex w-full items-center justify-center gap-2 rounded-lg border border-violet-500/50 bg-violet-600/20 px-4 py-2.5 text-sm font-semibold text-violet-100 hover:bg-violet-600/30"
        >
          <ShieldCheck className="h-4 w-4" />
          Set as Default Phone App
        </button>
      ) : null}

      <div className="mt-5 flex-1 rounded-xl border border-slate-800 bg-slate-900/70 p-3">
        <div className="mb-2 flex items-center justify-between">
          <span className="text-xs font-semibold uppercase tracking-wide text-slate-400">Live Call Activity</span>
          <button
            type="button"
            onClick={onClearLogs}
            className="flex items-center gap-1 rounded-md border border-slate-700 px-2 py-1 text-[11px] font-medium text-slate-300 hover:bg-slate-800"
          >
            <Trash2 className="h-3 w-3" />
            CLEAR
          </button>
        </div>
        <div
          ref={logRef}
          className="h-52 space-y-1 overflow-y-auto rounded-lg bg-slate-950 p-2.5 font-mono text-[11px] leading-relaxed text-slate-300"
        >
          {logs.length === 0 ? (
            <div className="text-slate-600">No activity yet. Logs appear here.</div>
          ) : (
            logs.map((entry) => (
              <div key={entry.id} className="break-words">
                <span className="text-slate-500">[{timeLabel(entry.at)}]</span> {entry.text}
              </div>
            ))
          )}
        </div>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-3">
        <button
          type="button"
          onClick={onOpenSettings}
          className="flex items-center justify-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-4 py-3 text-sm font-semibold text-slate-100 hover:bg-slate-800"
        >
          <SettingsIcon className="h-4 w-4" />
          Settings
        </button>
        <button
          type="button"
          onClick={onDisconnect}
          className="flex items-center justify-center gap-2 rounded-lg bg-red-600 px-4 py-3 text-sm font-semibold text-white hover:bg-red-500"
        >
          <Unplug className="h-4 w-4" />
          Disconnect Bridge
        </button>
      </div>

      <p className="mt-5 text-center text-xs text-slate-400">
        Only dial contacts who gave consent. Respect TRAI DND / local laws.
      </p>
    </div>
  );
}
