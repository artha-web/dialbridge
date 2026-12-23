import { useCallback, useEffect, useRef, useState } from "react";
import { io, type Socket } from "socket.io-client";
import { Call, Network, Preferences, batteryPercent, type CallStateEvent } from "./lib/native";
import {
  E164_REGEX,
  loadJson,
  maskPhone,
  type BridgeConfig,
  type BridgeSettings,
  type BridgeStatus,
  type CallEndStatus,
  type DeviceInfo,
  type LogEntry,
} from "./lib/types";
import PairScreen from "./screens/PairScreen";
import HomeScreen from "./screens/HomeScreen";
import SettingsScreen from "./screens/SettingsScreen";

const CONFIG_KEY = "dialbridge_config";
const SETTINGS_KEY = "dialbridge_settings";
const LOGS_KEY = "dialbridge_logs";
const BACKOFF_MS = [1000, 2000, 5000, 10000];
const HEARTBEAT_MS = 15_000;
const MIN_GAP_MS = 30_000;
const MAX_SESSION_CALLS = 100;

const DEFAULT_SETTINGS: BridgeSettings = { autoPlayAudio: true, playDelaySec: 1, autoCutSec: 35 };

interface ActiveCallInfo {
  callId: string;
  phone: string;
  maskedPhone: string;
  incoming: boolean;
  finished: boolean;
  offhookAt: number | null;
  autoPlay: boolean;
  audioUrl: string | null;
  playDelaySec: number;
  autoCutSec: number;
  route: string;
  ringTimer: ReturnType<typeof setTimeout> | null;
  playTimer: ReturnType<typeof setTimeout> | null;
  cutTimer: ReturnType<typeof setTimeout> | null;
}

function asRecord(raw: unknown): Record<string, unknown> {
  return typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {};
}

function numOr(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function str(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function randomHex(bytes: number): string {
  let out = "";
  for (let i = 0; i < bytes; i++) {
    out += Math.floor(Math.random() * 256)
      .toString(16)
      .padStart(2, "0");
  }
  return out;
}

export default function App() {
  const [hydrated, setHydrated] = useState(false);
  const [config, setConfig] = useState<BridgeConfig | null>(null);
  const [settings, setSettings] = useState<BridgeSettings>(DEFAULT_SETTINGS);
  const [screen, setScreen] = useState<"pair" | "home" | "settings">("pair");
  const [status, setStatus] = useState<BridgeStatus>("idle");
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [callLabel, setCallLabel] = useState("Idle - waiting for calls");
  const [battery, setBattery] = useState(0);
  const [deviceInfo, setDeviceInfo] = useState<DeviceInfo | null>(null);

  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const addLog = useCallback((text: string) => {
    setLogs((prev) => {
      const next = [
        ...prev,
        {
          id: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          at: Date.now(),
          text,
        },
      ].slice(-150);
      void Preferences.set({ key: LOGS_KEY, value: JSON.stringify(next) }).catch(() => undefined);
      return next;
    });
  }, []);

  const clearLogs = useCallback(() => {
    setLogs([]);
    void Preferences.remove({ key: LOGS_KEY }).catch(() => undefined);
  }, []);

  // Load saved config, settings and logs once.
  useEffect(() => {
    void (async () => {
      try {
        const [cfg, st, lg] = await Promise.all([
          Preferences.get({ key: CONFIG_KEY }),
          Preferences.get({ key: SETTINGS_KEY }),
          Preferences.get({ key: LOGS_KEY }),
        ]);
        const savedConfig = cfg.value ? (JSON.parse(cfg.value) as BridgeConfig) : null;
        if (savedConfig && savedConfig.serverUrl && savedConfig.roomId && savedConfig.token) {
          setConfig(savedConfig);
          setScreen("home");
        }
        setSettings(loadJson<BridgeSettings>(SETTINGS_KEY, st.value, DEFAULT_SETTINGS));
        if (lg.value) {
          const parsed: unknown = JSON.parse(lg.value);
          if (Array.isArray(parsed)) setLogs(parsed as LogEntry[]);
        }
      } catch {
        // Corrupt storage: start fresh.
      } finally {
        setHydrated(true);
      }
    })();
  }, []);

  // Bridge: socket connection, heartbeat and command handling.
  useEffect(() => {
    if (!config) {
      setStatus("idle");
      return;
    }

    let disposed = false;
    let socket: Socket | null = null;
    let attempt = 0;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
    let listenerHandle: { remove: () => Promise<void> } | null = null;
    let call: ActiveCallInfo | null = null;
    let incoming: ActiveCallInfo | null = null;
    let lastEndedAt = 0;
    let sessionCalls = 0;
    let lastStatusLine = "";

    const clearCallTimers = (info: ActiveCallInfo) => {
      if (info.ringTimer) clearTimeout(info.ringTimer);
      if (info.playTimer) clearTimeout(info.playTimer);
      if (info.cutTimer) clearTimeout(info.cutTimer);
      info.ringTimer = null;
      info.playTimer = null;
      info.cutTimer = null;
    };

    const sendHeartbeat = async () => {
      try {
        const info = await Call.getDeviceInfo().catch(() => null);
        const level = await batteryPercent();
        const net = await Network.getStatus().catch(() => ({ connected: true }));
        if (disposed) return;
        if (info) setDeviceInfo(info);
        setBattery(level);
        if (socket && socket.connected) {
          socket.emit("HEARTBEAT", {
            battery: level,
            dialerRole: info?.dialerRole ?? "Unknown",
            signal: net.connected ? 100 : 0,
            isConnected: net.connected,
          });
        }
        const line = `Battery ${level}% - Default Dialer: ${info?.isDefaultDialer ?? false}`;
        if (line !== lastStatusLine) {
          lastStatusLine = line;
          addLog(line);
        }
      } catch {
        // Ignore heartbeat failures; the reconnect logic handles real connection problems.
      }
    };

    const finishOutgoing = (
      s: Socket,
      info: ActiveCallInfo,
      endStatus: CallEndStatus,
      durationSec: number,
      note?: string,
    ) => {
      if (info.finished) return;
      info.finished = true;
      clearCallTimers(info);
      if (call === info) call = null;
      lastEndedAt = Date.now();
      s.emit("CALL_ENDED", { callId: info.callId, durationSec, status: endStatus });
      void Call.stopAudio().catch(() => undefined);
      addLog(`${note ?? "Call ended"} - ${info.maskedPhone} - ${endStatus} (${durationSec}s)`);
      setCallLabel("Idle - waiting for calls");
    };

    const handleCallState = (s: Socket, event: CallStateEvent) => {
      if (event.state === "RINGING") {
        if (call || incoming) return;
        const phone = event.number ? event.number.replace(/[\s\-()]/g, "") : "";
        const inc: ActiveCallInfo = {
          callId: `inc_${randomHex(8)}`,
          phone,
          maskedPhone: phone ? maskPhone(phone) : "Unknown caller",
          incoming: true,
          finished: false,
          offhookAt: null,
          autoPlay: false,
          audioUrl: null,
          playDelaySec: 0,
          autoCutSec: 0,
          route: "",
          ringTimer: null,
          playTimer: null,
          cutTimer: null,
        };
        incoming = inc;
        s.emit("INCOMING_CALL", { callId: inc.callId, number: E164_REGEX.test(phone) ? phone : null });
        setCallLabel(`Incoming call from ${inc.maskedPhone}...`);
        addLog(`Incoming call from ${inc.maskedPhone}`);
        return;
      }

      if (event.state === "OFFHOOK") {
        if (call && !call.incoming && call.offhookAt === null) {
          call.offhookAt = Date.now();
          if (call.ringTimer) {
            clearTimeout(call.ringTimer);
            call.ringTimer = null;
          }
          const info = call;
          setCallLabel(`In call with ${info.maskedPhone}...`);
          info.playTimer = setTimeout(() => {
            void (async () => {
              if (call !== info || info.finished) return;
              if (info.autoPlay && info.audioUrl) {
                try {
                  await Call.playAudioInCall({ url: info.audioUrl, route: info.route });
                  if (call === info && !info.finished) {
                    s.emit("CALL_STATE", { callId: info.callId, state: "PLAYING" });
                    setCallLabel(`Playing audio - ${info.maskedPhone}`);
                    addLog("Playing audio in call");
                  }
                } catch (error) {
                  addLog(`Audio playback failed: ${error instanceof Error ? error.message : "unknown"}`);
                }
              }
              if (call !== info || info.finished) return;
              info.cutTimer = setTimeout(() => {
                if (call === info && !info.finished) {
                  addLog("Auto-cut reached - ending call");
                  void Call.endCall()
                    .then((result) => {
                      if (result && !result.ok) {
                        addLog(result.message ?? "Set as Default Phone App to auto-end");
                      }
                    })
                    .catch(() => undefined);
                }
              }, Math.max(1, info.autoCutSec) * 1000);
            })();
          }, Math.max(0, info.playDelaySec) * 1000);
          return;
        }
        if (!call && incoming && incoming.offhookAt === null) {
          incoming.offhookAt = Date.now();
          setCallLabel(`In call with ${incoming.maskedPhone}...`);
        }
        return;
      }

      if (event.state === "IDLE") {
        if (call && !call.incoming) {
          const info = call;
          if (info.offhookAt) {
            finishOutgoing(s, info, "COMPLETED", Math.floor((Date.now() - info.offhookAt) / 1000));
          } else {
            finishOutgoing(s, info, "NO_ANSWER", 0);
          }
          return;
        }
        if (incoming) {
          const inc = incoming;
          incoming = null;
          const durationSec = inc.offhookAt ? Math.floor((Date.now() - inc.offhookAt) / 1000) : 0;
          s.emit("CALL_ENDED", {
            callId: inc.callId,
            durationSec,
            status: inc.offhookAt ? "COMPLETED" : "REJECTED",
          });
          addLog(inc.offhookAt ? `Incoming call ended (${durationSec}s)` : "Incoming call missed or rejected");
          lastEndedAt = Date.now();
          setCallLabel("Idle - waiting for calls");
        }
      }
    };

    const onDial = async (s: Socket, raw: unknown) => {
      const payload = asRecord(raw);
      const callId = str(payload.callId);
      const phone = str(payload.phone).replace(/[\s\-()]/g, "");
      if (!callId) return;

      const rejectCall = (endStatus: CallEndStatus, message: string) => {
        s.emit("CALL_ENDED", { callId, durationSec: 0, status: endStatus });
        addLog(message);
      };

      if (!E164_REGEX.test(phone)) {
        rejectCall("FAILED", "DIAL rejected: number is not E.164");
        return;
      }
      if (call) {
        s.emit("CALL_BUSY", { callId });
        addLog("DIAL rejected: busy with another call");
        return;
      }
      if (incoming) {
        s.emit("CALL_BUSY", { callId });
        addLog("DIAL rejected: an incoming call is ringing");
        return;
      }
      if (lastEndedAt > 0 && Date.now() - lastEndedAt < MIN_GAP_MS) {
        const waitSec = Math.ceil((MIN_GAP_MS - (Date.now() - lastEndedAt)) / 1000);
        rejectCall("FAILED", `Gap guard: wait ${waitSec}s before the next call`);
        return;
      }
      if (sessionCalls >= MAX_SESSION_CALLS) {
        rejectCall("FAILED", "Session limit reached (max 100 calls). Restart the app.");
        return;
      }

      const cfg = settingsRef.current;
      const info: ActiveCallInfo = {
        callId,
        phone,
        maskedPhone: maskPhone(phone),
        incoming: false,
        finished: false,
        offhookAt: null,
        autoPlay: typeof payload.autoPlay === "boolean" ? payload.autoPlay : cfg.autoPlayAudio,
        audioUrl: str(payload.audioUrl) || null,
        playDelaySec: numOr(payload.playDelaySec, cfg.playDelaySec),
        autoCutSec: numOr(payload.autoCutSec, cfg.autoCutSec),
        route: str(payload.route, "phone_speaker"),
        ringTimer: null,
        playTimer: null,
        cutTimer: null,
      };
      call = info;
      sessionCalls += 1;

      s.emit("CALL_STATE", { callId, state: "DIALING" });
      setCallLabel(`Dialing ${info.maskedPhone}...`);
      addLog(`DIAL ${info.maskedPhone} (SIM ${numOr(payload.simSlot, 1)})`);

      const ringTimeoutSec = Math.max(10, numOr(payload.ringTimeoutSec, 30));
      info.ringTimer = setTimeout(() => {
        if (call === info && info.offhookAt === null) {
          addLog("Ring timeout - no answer");
          void Call.endCall().catch(() => undefined);
          finishOutgoing(s, info, "NO_ANSWER", 0, "No answer");
        }
      }, ringTimeoutSec * 1000);

      try {
        await Call.makeCall({ number: phone, simSlot: numOr(payload.simSlot, 1) });
      } catch (error) {
        if (call === info && !info.finished) {
          finishOutgoing(
            s,
            info,
            "FAILED",
            0,
            `Could not start call: ${error instanceof Error ? error.message : "unknown error"}`,
          );
        }
      }
    };

    const onSendSms = async (s: Socket, raw: unknown) => {
      const payload = asRecord(raw);
      const smsId = str(payload.smsId);
      const to = str(payload.to).replace(/[\s\-()]/g, "");
      const message = str(payload.message);
      if (!smsId) return;
      if (!E164_REGEX.test(to) || !message) {
        s.emit("SMS_SENT", { smsId, status: "FAILED" });
        addLog("SEND_SMS rejected: invalid number or empty message");
        return;
      }
      try {
        await Call.sendSms({ to, message });
        s.emit("SMS_SENT", { smsId, status: "SENT" });
        addLog(`SMS sent to ${maskPhone(to)}`);
      } catch (error) {
        s.emit("SMS_SENT", { smsId, status: "FAILED" });
        addLog(`SMS failed: ${error instanceof Error ? error.message : "unknown error"}`);
      }
    };

    const onAnswer = async () => {
      try {
        await Call.answerCall();
        addLog("Answering incoming call");
      } catch (error) {
        addLog(`Answer failed: ${error instanceof Error ? error.message : "unknown error"}`);
      }
    };

    const onHangup = async (raw: unknown) => {
      const payload = asRecord(raw);
      const hangupId = str(payload.callId);
      try {
        const result = await Call.endCall();
        if (result && !result.ok) {
          addLog(result.message ?? "Set as Default Phone App to auto-end");
          // The phone could not end the call (not the default dialer). If it was an
          // incoming call that never connected, release the server state anyway.
          if (incoming && incoming.callId === hangupId && incoming.offhookAt === null && socket) {
            const inc = incoming;
            incoming = null;
            socket.emit("CALL_ENDED", { callId: inc.callId, durationSec: 0, status: "REJECTED" });
            setCallLabel("Idle - waiting for calls");
          }
        } else {
          addLog("Hangup requested from dashboard");
        }
      } catch (error) {
        addLog(`Hangup failed: ${error instanceof Error ? error.message : "unknown error"}`);
      }
    };

    const scheduleReconnect = (s: Socket) => {
      if (disposed || socket !== s || reconnectTimer) return;
      const delay = BACKOFF_MS[Math.min(attempt, BACKOFF_MS.length - 1)];
      attempt += 1;
      setStatus("connecting");
      reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        if (disposed || s.connected) return;
        s.removeAllListeners();
        s.disconnect();
        connect();
      }, delay);
    };

    const connect = () => {
      if (disposed) return;
      setStatus("connecting");
      const s = io(`${config.serverUrl}/agent`, {
        auth: {
          roomId: config.roomId,
          pairingCode: config.pairingCode,
          deviceId: config.deviceId,
          deviceName: config.deviceName,
          token: config.token,
        },
        transports: ["polling", "websocket"],
        upgrade: true,
        reconnection: false,
        timeout: 10000,
        forceNew: true,
      });
      socket = s;

      s.on("connect", () => {
        if (disposed || socket !== s) return;
        attempt = 0;
        setStatus("connected");
        addLog(`Connected to server - room ${config.roomId} (${config.deviceName})`);
        if (heartbeatTimer) clearInterval(heartbeatTimer);
        heartbeatTimer = setInterval(() => void sendHeartbeat(), HEARTBEAT_MS);
        void sendHeartbeat();
        void Call.startBridgeService().catch(() => undefined);
      });

      s.on("connect_error", (error: Error) => {
        if (disposed || socket !== s) return;
        addLog(`Connection error: ${error.message}`);
        setStatus("disconnected");
        scheduleReconnect(s);
      });

      s.on("disconnect", (reason: string) => {
        if (disposed || socket !== s) return;
        if (heartbeatTimer) {
          clearInterval(heartbeatTimer);
          heartbeatTimer = null;
        }
        addLog(`Disconnected: ${reason}`);
        setStatus("disconnected");
        scheduleReconnect(s);
      });

      s.on("DIAL", (raw: unknown) => {
        void onDial(s, raw);
      });
      s.on("ANSWER", () => {
        void onAnswer();
      });
      s.on("HANGUP", (raw: unknown) => {
        void onHangup(raw);
      });
      s.on("SEND_SMS", (raw: unknown) => {
        void onSendSms(s, raw);
      });
      s.on("PING", () => {
        s.emit("PONG", { t: Date.now() });
      });
    };

    void (async () => {
      try {
        listenerHandle = await Call.addListener("callState", (event) => {
          if (disposed || !socket) return;
          handleCallState(socket, event);
        });
      } catch {
        addLog("Could not register the call state listener");
      }
      if (!disposed) connect();
    })();

    return () => {
      disposed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (heartbeatTimer) clearInterval(heartbeatTimer);
      if (call) clearCallTimers(call);
      if (incoming) clearCallTimers(incoming);
      if (listenerHandle) void listenerHandle.remove().catch(() => undefined);
      if (socket) {
        socket.removeAllListeners();
        socket.disconnect();
      }
      socket = null;
    };
  }, [config, addLog]);

  const onPaired = useCallback(
    (next: BridgeConfig) => {
      void Preferences.set({ key: CONFIG_KEY, value: JSON.stringify(next) }).catch(() => undefined);
      setConfig(next);
      setScreen("home");
      addLog(`Paired as ${next.deviceName}`);
    },
    [addLog],
  );

  const onDisconnect = useCallback(() => {
    void Preferences.remove({ key: CONFIG_KEY }).catch(() => undefined);
    setConfig(null);
    setScreen("pair");
    setStatus("idle");
    setCallLabel("Idle - waiting for calls");
    addLog("Bridge disconnected");
  }, [addLog]);

  const onChangeSettings = useCallback((next: BridgeSettings) => {
    setSettings(next);
    void Preferences.set({ key: SETTINGS_KEY, value: JSON.stringify(next) }).catch(() => undefined);
  }, []);

  if (!hydrated) {
    return (
      <div className="flex min-h-screen items-center justify-center text-sm text-slate-400">
        Loading DialBridge Agent...
      </div>
    );
  }

  if (!config || screen === "pair") {
    return <PairScreen initialConfig={config} onPaired={onPaired} onDisconnect={onDisconnect} />;
  }

  if (screen === "settings") {
    return (
      <SettingsScreen settings={settings} onChangeSettings={onChangeSettings} onBack={() => setScreen("home")} />
    );
  }

  return (
    <HomeScreen
      config={config}
      status={status}
      logs={logs}
      callLabel={callLabel}
      battery={battery}
      deviceInfo={deviceInfo}
      onClearLogs={clearLogs}
      onOpenSettings={() => setScreen("settings")}
      onDisconnect={onDisconnect}
    />
  );
}
