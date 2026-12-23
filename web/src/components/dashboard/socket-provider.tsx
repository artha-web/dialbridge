"use client";

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { io, type Socket } from "socket.io-client";
import type { DeviceView, QueueSnapshot, CallUpdate } from "@/lib/queue-engine";

export interface IncomingCallView {
  callId: string;
  maskedPhone: string;
  startedAt: string;
  answered?: boolean;
}

interface DashboardContextValue {
  socket: Socket | null;
  connected: boolean;
  devices: DeviceView[];
  activeDevice: DeviceView | null;
  phoneOnline: boolean;
  queue: QueueSnapshot | null;
  call: CallUpdate | null;
  incoming: IncomingCallView | null;
}

const DashboardContext = createContext<DashboardContextValue | null>(null);

interface DevicePayload {
  devices: DeviceView[];
}

/**
 * Holds one Socket.io connection for the whole dashboard.
 * The session JWT stays in the httpOnly cookie; the browser never reads it.
 */
export function DashboardProvider({ roomId, children }: { roomId: string; children: ReactNode }) {
  const [socket, setSocket] = useState<Socket | null>(null);
  const [connected, setConnected] = useState(false);
  const [devices, setDevices] = useState<DeviceView[]>([]);
  const [queue, setQueue] = useState<QueueSnapshot | null>(null);
  const [call, setCall] = useState<CallUpdate | null>(null);
  const [incoming, setIncoming] = useState<IncomingCallView | null>(null);

  useEffect(() => {
    const s = io({
      auth: { roomId },
      withCredentials: true,
      // Polling first, then upgrade to WebSocket. Some reverse proxies block WebSocket upgrades.
      transports: ["polling", "websocket"],
      upgrade: true,
      reconnection: true,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 10000,
    });
    setSocket(s);

    s.on("connect", () => setConnected(true));
    s.on("disconnect", () => setConnected(false));
    s.on("connect_error", () => setConnected(false));
    s.on("device:update", (payload: DevicePayload) => {
      if (payload && Array.isArray(payload.devices)) setDevices(payload.devices);
    });
    s.on("queue:update", (snapshot: QueueSnapshot) => setQueue(snapshot));
    s.on("call:update", (update: CallUpdate | null) => setCall(update));
    s.on("incoming_call", (view: IncomingCallView | null) => setIncoming(view));

    return () => {
      s.removeAllListeners();
      s.disconnect();
    };
  }, [roomId]);

  const value = useMemo<DashboardContextValue>(() => {
    const activeDevice = devices.find((d) => d.isOnline) ?? devices[0] ?? null;
    return {
      socket,
      connected,
      devices,
      activeDevice,
      phoneOnline: devices.some((d) => d.isOnline),
      queue,
      call,
      incoming,
    };
  }, [socket, connected, devices, queue, call, incoming]);

  return <DashboardContext.Provider value={value}>{children}</DashboardContext.Provider>;
}

export function useDashboard(): DashboardContextValue {
  const ctx = useContext(DashboardContext);
  if (!ctx) throw new Error("useDashboard must be used inside DashboardProvider");
  return ctx;
}
