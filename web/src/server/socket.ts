import type { Server as HttpServer } from "node:http";
import { Server as SocketIOServer, type Socket } from "socket.io";
import { prisma } from "../lib/prisma";
import { verifyAgentToken, verifySessionToken } from "../lib/auth";
import { LIMITS, SESSION_COOKIE } from "../lib/constants";
import {
  agentRoomKey,
  emitToAgents,
  emitToUserRoom,
  getQueueRuntime,
  getRuntime,
  roomKey,
  setIO,
} from "../lib/realtime";
import {
  answerIncomingCall,
  emitDeviceUpdate,
  emitQueueUpdate,
  getActiveCallForUser,
  handleAgentDisconnect,
  handleCallEnded,
  handleCallState,
  handleHeartbeat,
  handleIncomingCall,
  handleIncomingSms,
  handleSmsSent,
  rejectIncomingCall,
  toCallUpdate,
} from "../lib/queue-engine";
import { maskPhone } from "../lib/mask";

interface AgentSocketData {
  userId: string;
  roomId: string;
  deviceId: string;
}

interface WebSocketData {
  userId: string;
  roomId: string;
}

function asRecord(raw: unknown): Record<string, unknown> {
  return typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {};
}

function parseCookie(header: string | undefined, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index === -1) continue;
    const key = part.slice(0, index).trim();
    if (key === name) return decodeURIComponent(part.slice(index + 1).trim());
  }
  return null;
}

/** Server-side socket logic. Never trust data sent by a socket before checking its identity. */
export async function attachSocketServer(httpServer: HttpServer): Promise<SocketIOServer> {
  const runtime = getRuntime();
  const io = new SocketIOServer(httpServer, {
    serveClient: false,
    cors: { origin: true, credentials: true },
    pingInterval: 20000,
    pingTimeout: 15000,
  });
  setIO(io);

  // -------------------------------------------------------------------------
  // Dashboard namespace (default "/"): JWT session cookie or auth.token
  // -------------------------------------------------------------------------
  io.use(async (socket, next) => {
    try {
      const auth = asRecord(socket.handshake.auth);
      let token = typeof auth.token === "string" ? auth.token : "";
      if (!token) {
        const cookie = parseCookie(socket.handshake.headers.cookie, SESSION_COOKIE);
        if (cookie) token = cookie;
      }
      const payload = verifySessionToken(token);
      if (!payload) {
        console.warn("[socket] rejected dashboard connection: missing or invalid JWT");
        next(new Error("unauthorized"));
        return;
      }
      const room = await prisma.room.findUnique({ where: { userId: payload.userId } });
      if (!room) {
        next(new Error("room_not_found"));
        return;
      }
      const requested = typeof auth.roomId === "string" ? auth.roomId : "";
      if (requested && requested !== room.roomId) {
        // Room isolation: a user can only ever join their own room.
        console.warn("[socket] rejected dashboard room mismatch", { userId: payload.userId });
        next(new Error("room_mismatch"));
        return;
      }
      socket.data = { userId: payload.userId, roomId: room.roomId };
      next();
    } catch {
      next(new Error("auth_failed"));
    }
  });

  io.on("connection", async (socket: Socket) => {
    const data = socket.data as WebSocketData;
    try {
      runtime.roomByUser.set(data.userId, data.roomId);
      await socket.join(roomKey(data.roomId));

      await emitDeviceUpdate(data.userId);
      await emitQueueUpdate(data.userId);

      const active = getActiveCallForUser(data.userId);
      socket.emit("call:update", active ? toCallUpdate(active) : null);

      const incoming = runtime.incoming.get(data.userId);
      socket.emit(
        "incoming_call",
        incoming
          ? {
              callId: incoming.callId,
              maskedPhone: incoming.number === "Unknown" ? "Unknown caller" : maskPhone(incoming.number),
              startedAt: new Date(incoming.startedAt).toISOString(),
            }
          : null,
      );

      // Web clients may answer or reject an incoming call from the dialer page.
      socket.on("INCOMING_ANSWER", async () => {
        await answerIncomingCall(data.userId).catch(() => undefined);
      });
      socket.on("INCOMING_REJECT", async () => {
        await rejectIncomingCall(data.userId).catch(() => undefined);
      });
      // Phone Tester: relay PING to the paired phone; the agent PONG comes back to this room.
      socket.on("PING", () => {
        emitToAgents(data.userId, "PING", { t: Date.now() });
      });
    } catch (error) {
      console.error("[socket] dashboard connection error:", error instanceof Error ? error.message : "unknown");
    }
  });

  // -------------------------------------------------------------------------
  // Agent namespace ("/agent"): device token from pairing, or the single-use
  // pairing code while it is still valid.
  // -------------------------------------------------------------------------
  const agentNsp = io.of("/agent");

  agentNsp.use(async (socket, next) => {
    try {
      const auth = asRecord(socket.handshake.auth);
      const roomId = typeof auth.roomId === "string" ? auth.roomId.trim().toLowerCase() : "";
      const pairingCode = typeof auth.pairingCode === "string" ? auth.pairingCode.trim() : "";
      const deviceId = typeof auth.deviceId === "string" ? auth.deviceId.trim() : "";
      const token = typeof auth.token === "string" ? auth.token : "";

      if (!/^[a-z0-9]{8}$/.test(roomId)) {
        console.warn("[agent] rejected: invalid room id format");
        next(new Error("invalid_room"));
        return;
      }
      const room = await prisma.room.findUnique({ where: { roomId } });
      if (!room) {
        console.warn("[agent] rejected: room not found", { roomId });
        next(new Error("room_not_found"));
        return;
      }

      let device = deviceId
        ? await prisma.device.findFirst({ where: { id: deviceId, userId: room.userId, roomId } })
        : null;

      if (token) {
        const payload = verifyAgentToken(token);
        const valid =
          payload !== null &&
          payload.userId === room.userId &&
          payload.roomId === roomId &&
          (!deviceId || payload.deviceId === deviceId);
        if (!valid) {
          console.warn("[agent] rejected: agent token does not match room", { roomId });
          next(new Error("unauthorized"));
          return;
        }
        if (!device) {
          device = await prisma.device.findFirst({ where: { id: payload.deviceId, userId: room.userId } });
        }
      } else {
        // Pairing handshake: userId comes from the room, pairing code must match and be unexpired.
        if (room.pairingCode !== pairingCode || room.pairingExpiresAt.getTime() <= Date.now()) {
          console.warn("[agent] rejected: pairing code mismatch or expired", { roomId });
          next(new Error("invalid_pairing"));
          return;
        }
      }

      if (!device) {
        console.warn("[agent] rejected: device is not paired", { roomId });
        next(new Error("device_not_paired"));
        return;
      }

      socket.data = { userId: room.userId, roomId, deviceId: device.id };
      next();
    } catch {
      next(new Error("auth_failed"));
    }
  });

  agentNsp.on("connection", async (socket: Socket) => {
    const data = socket.data as AgentSocketData;
    const { userId, roomId, deviceId } = data;
    try {
      // Only one agent per user: disconnect an older socket.
      const previous = runtime.onlineAgents.get(userId);
      if (previous && previous.socketId !== socket.id) {
        agentNsp.sockets.get(previous.socketId)?.disconnect(true);
      }
      runtime.onlineAgents.set(userId, { socketId: socket.id, deviceId });
      runtime.roomByUser.set(userId, roomId);

      await socket.join(roomKey(roomId));
      await socket.join(agentRoomKey(userId));
      await prisma.device
        .update({ where: { id: deviceId }, data: { isOnline: true, socketId: socket.id, lastHeartbeatAt: new Date() } })
        .catch(() => undefined);

      console.log(`[agent] device ${deviceId} connected to room ${roomId}`);
      await emitDeviceUpdate(userId);
      await emitQueueUpdate(userId);

      socket.on("HEARTBEAT", (raw: unknown) => {
        const payload = asRecord(raw);
        void handleHeartbeat(userId, {
          battery: payload.battery,
          dialerRole: payload.dialerRole,
        }).catch(() => undefined);
      });

      socket.on("CALL_STATE", (raw: unknown) => {
        const payload = asRecord(raw);
        void handleCallState(userId, { callId: payload.callId, state: payload.state }).catch(() => undefined);
      });

      socket.on("CALL_ENDED", (raw: unknown) => {
        const payload = asRecord(raw);
        void handleCallEnded(userId, {
          callId: payload.callId,
          durationSec: payload.durationSec,
          status: payload.status,
        }).catch(() => undefined);
      });

      socket.on("CALL_BUSY", (raw: unknown) => {
        const payload = asRecord(raw);
        void handleCallEnded(userId, { callId: payload.callId, durationSec: 0, status: "BUSY" }).catch(
          () => undefined,
        );
      });

      socket.on("INCOMING_CALL", (raw: unknown) => {
        const payload = asRecord(raw);
        void handleIncomingCall(userId, { number: payload.number, callId: payload.callId }).catch(() => undefined);
      });

      socket.on("INCOMING_REJECTED_LOCAL", () => {
        const incoming = runtime.incoming.get(userId);
        if (!incoming) return;
        void handleCallEnded(userId, { callId: incoming.callId, durationSec: 0, status: "REJECTED" }).catch(
          () => undefined,
        );
      });

      socket.on("SMS_SENT", (raw: unknown) => {
        const payload = asRecord(raw);
        void handleSmsSent(userId, { smsId: payload.smsId, status: payload.status }).catch(() => undefined);
      });

      socket.on("SMS_RECEIVED", (raw: unknown) => {
        const payload = asRecord(raw);
        void handleIncomingSms(userId, { from: payload.from, body: payload.body }).catch(() => undefined);
      });

      socket.on("PING", () => {
        socket.emit("PONG", { t: Date.now() });
        runtime.lastPong.set(userId, Date.now());
      });

      socket.on("PONG", (raw: unknown) => {
        runtime.lastPong.set(userId, Date.now());
        const payload = asRecord(raw);
        void emitToUserRoom(userId, "PONG", { t: payload.t ?? Date.now() });
      });

      socket.on("disconnect", () => {
        console.log(`[agent] device ${deviceId} disconnected`);
        void handleAgentDisconnect(userId, socket.id).catch(() => undefined);
      });
    } catch (error) {
      console.error("[agent] connection error:", error instanceof Error ? error.message : "unknown");
      socket.disconnect(true);
    }
  });

  // -------------------------------------------------------------------------
  // Heartbeat sweep: mark agents offline when heartbeats stop.
  // -------------------------------------------------------------------------
  if (runtime.heartbeatSweep) clearInterval(runtime.heartbeatSweep);
  runtime.heartbeatSweep = setInterval(() => {
    void (async () => {
      const now = Date.now();
      for (const [userId, agent] of Array.from(runtime.onlineAgents.entries())) {
        const device = await prisma.device
          .findUnique({ where: { id: agent.deviceId }, select: { lastHeartbeatAt: true } })
          .catch(() => null);
        if (!device) continue;
        const last = device.lastHeartbeatAt?.getTime() ?? 0;
        if (now - last > LIMITS.AGENT_HEARTBEAT_TIMEOUT_MS) {
          console.warn("[agent] heartbeat timeout, disconnecting", { userId });
          const socket = agentNsp.sockets.get(agent.socketId);
          if (socket) {
            socket.disconnect(true);
          } else {
            await handleAgentDisconnect(userId, agent.socketId).catch(() => undefined);
          }
        }
      }
    })();
  }, 15_000);
  runtime.heartbeatSweep.unref?.();

  // Queue state lives in memory per user and is read on demand by emitQueueUpdate.
  return io;
}

export function getQueueDebugState(userId: string): string {
  return getQueueRuntime(userId).status;
}
