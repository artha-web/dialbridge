import { useEffect, useState, type FormEvent } from "react";
import { Link2, PhoneCall, ShieldCheck, Unplug } from "lucide-react";
import { Call, isNative } from "../lib/native";
import type { BridgeConfig, DeviceInfo } from "../lib/types";

interface Props {
  initialConfig: BridgeConfig | null;
  onPaired: (config: BridgeConfig) => void;
  onDisconnect: () => void;
}

interface PairResponse {
  paired?: boolean;
  deviceId?: string;
  token?: string;
  error?: string;
}

export default function PairScreen({ initialConfig, onPaired, onDisconnect }: Props) {
  const [serverUrl, setServerUrl] = useState(initialConfig?.serverUrl ?? "");
  const [roomId, setRoomId] = useState(initialConfig?.roomId ?? "");
  const [pairingCode, setPairingCode] = useState("");
  const [info, setInfo] = useState<DeviceInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void Call.getDeviceInfo()
      .then(setInfo)
      .catch(() => undefined);
  }, []);

  async function onPair(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setNotice(null);

    const url = serverUrl.trim().replace(/\/+$/, "");
    const room = roomId.trim().toLowerCase();
    const code = pairingCode.trim();

    if (!/^https?:\/\/.+/i.test(url)) {
      setError("Server URL must start with http:// or https://");
      return;
    }
    if (!/^[a-z0-9]{8}$/.test(room)) {
      setError("Room ID must be 8 lowercase letters or digits");
      return;
    }
    if (!/^\d{6}$/.test(code)) {
      setError("Pairing code must be 6 digits");
      return;
    }

    setBusy(true);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const deviceInfo = await Call.getDeviceInfo().catch(() => null);
      const manufacturer = deviceInfo?.manufacturer?.trim() ?? "";
      const model = deviceInfo?.model?.trim() || "Android Phone";
      const deviceName = `${manufacturer} ${model}`.trim() || "Android Phone";
      const response = await fetch(`${url}/api/v1/devices/pair`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          roomId: room,
          pairingCode: code,
          deviceName,
          model,
          androidVersion: deviceInfo?.androidVersion ?? "Unknown",
        }),
        signal: controller.signal,
      });
      const data = (await response.json().catch(() => ({}))) as PairResponse;
      if (!response.ok || !data.deviceId || !data.token) {
        throw new Error(data.error ?? `Pairing failed (HTTP ${response.status})`);
      }
      onPaired({ serverUrl: url, roomId: room, pairingCode: code, deviceId: data.deviceId, deviceName, token: data.token });
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        setError("Server did not answer in time. Check the Server URL and your network.");
      } else {
        setError(err instanceof Error ? err.message : "Pairing failed");
      }
    } finally {
      clearTimeout(timer);
      setBusy(false);
    }
  }

  async function onSetDefaultDialer() {
    setError(null);
    setNotice(null);
    try {
      await Call.requestDefaultDialer();
      setNotice("Follow the Android prompt to set DialBridge Agent as your default Phone app.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not open the default Phone app prompt");
    }
  }

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-md flex-col px-5 py-8">
      <div className="mb-6 flex items-center gap-3">
        <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-violet-600 text-white">
          <PhoneCall className="h-5 w-5" />
        </div>
        <div>
          <h1 className="text-xl font-bold text-white">DialBridge Agent</h1>
          <p className="text-xs text-slate-400">Connect your own phone to your own dashboard</p>
        </div>
      </div>

      {!isNative ? (
        <div className="mb-4 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200">
          Browser preview mode. Calls and SMS are simulated here. Install the Android APK to use your real SIM.
        </div>
      ) : null}

      <form onSubmit={onPair} className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
        <div className="space-y-1.5">
          <label htmlFor="server-url" className="text-xs font-medium text-slate-300">
            Server URL
          </label>
          <input
            id="server-url"
            value={serverUrl}
            onChange={(e) => setServerUrl(e.target.value)}
            placeholder="https://dialbridge.example.com"
            inputMode="url"
            autoCapitalize="none"
            autoCorrect="off"
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white outline-none placeholder:text-slate-600 focus:border-violet-500"
            required
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <label htmlFor="room-id" className="text-xs font-medium text-slate-300">
              Room ID (8 chars)
            </label>
            <input
              id="room-id"
              value={roomId}
              onChange={(e) => setRoomId(e.target.value.toLowerCase())}
              placeholder="c9ebbc03"
              maxLength={8}
              autoCapitalize="none"
              autoCorrect="off"
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2.5 font-mono text-sm tracking-widest text-white outline-none placeholder:text-slate-600 focus:border-violet-500"
              required
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="pairing-code" className="text-xs font-medium text-slate-300">
              Pairing Code (6 digits)
            </label>
            <input
              id="pairing-code"
              value={pairingCode}
              onChange={(e) => setPairingCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
              placeholder="123456"
              inputMode="numeric"
              maxLength={6}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2.5 font-mono text-sm tracking-widest text-white outline-none placeholder:text-slate-600 focus:border-violet-500"
              required
            />
          </div>
        </div>

        {error ? (
          <div className="rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-200">{error}</div>
        ) : null}
        {notice ? (
          <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3 text-sm text-emerald-200">
            {notice}
          </div>
        ) : null}

        <button
          type="submit"
          disabled={busy}
          className="flex w-full items-center justify-center gap-2 rounded-lg bg-violet-600 px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-violet-500 disabled:opacity-60"
        >
          <Link2 className="h-4 w-4" />
          {busy ? "Pairing..." : "Pair & Connect"}
        </button>
      </form>

      <div className="mt-4 space-y-3">
        <button
          type="button"
          onClick={() => void onSetDefaultDialer()}
          className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-4 py-3 text-sm font-semibold text-slate-100 transition-colors hover:bg-slate-800"
        >
          <ShieldCheck className="h-4 w-4" />
          Set as Default Phone App
        </button>
        <button
          type="button"
          onClick={onDisconnect}
          className="flex w-full items-center justify-center gap-2 rounded-lg bg-red-600 px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-red-500"
        >
          <Unplug className="h-4 w-4" />
          Disconnect Bridge
        </button>
      </div>

      {info ? (
        <p className="mt-4 text-center text-[11px] text-slate-500">
          Device: {info.manufacturer} {info.model} - Android {info.androidVersion || "unknown"}
        </p>
      ) : null}

      <p className="mt-auto pt-8 text-center text-xs leading-relaxed text-slate-400">
        Only dial contacts who gave consent. Respect TRAI DND / local laws.
      </p>
    </div>
  );
}
