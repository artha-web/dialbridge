import type { Server as SocketIOServer } from "socket.io";
import { prisma } from "./prisma";

export type QueueRunStatus = "idle" | "running" | "paused" | "stopped";
export type AudioRoute = "phone_speaker" | "pc_speaker" | "system_default";
export type CallEndStatus = "COMPLETED" | "NO_ANSWER" | "BUSY" | "REJECTED" | "FAILED";
export type CallState = "DIALING" | "RINGING" | "PLAYING" | "ENDED";

export const CALL_END_STATUSES: readonly CallEndStatus[] = [
  "COMPLETED",
  "NO_ANSWER",
  "BUSY",
  "REJECTED",
  "FAILED",
];

export interface QueueSettings {
  queueId: string;
  audioId: string | null;
  audioFileName: string | null;
  audioUrl: string | null;
  simSlot: number;
  playDelaySec: number;
  autoCutSec: number;
  ringTimeoutSec: number;
  gapSec: number;
  route: AudioRoute;
}

export interface CallResult {
  callId: string;
  durationSec: number;
  status: CallEndStatus;
}

export interface ActiveCall {
  callId: string;
  userId: string;
  phone: string;
  status: CallState;
  startedAt: number;
  source: "dialer" | "queue" | "api";
  audioFileName: string | null;
  queueItemId: string | null;
  queueId: string | null;
  timeout: NodeJS.Timeout | null;
  resolve: ((result: CallResult) => void) | null;
  result: CallResult | null;
  settled: boolean;
}

export interface IncomingCallState {
  callId: string;
  number: string;
  startedAt: number;
}

export interface QueueRuntime {
  status: QueueRunStatus;
  error: string | null;
  consecutiveFailures: number;
  currentItemId: string | null;
  settings: QueueSettings | null;
  loopRunning: boolean;
  wake: (() => void) | null;
  gapTimer: NodeJS.Timeout | null;
}

export interface OnlineAgent {
  socketId: string;
  deviceId: string;
}

export interface DialbridgeRuntime {
  io: SocketIOServer | null;
  queues: Map<string, QueueRuntime>;
  calls: Map<string, ActiveCall>;
  callByUser: Map<string, string>;
  incoming: Map<string, IncomingCallState>;
  onlineAgents: Map<string, OnlineAgent>;
  roomByUser: Map<string, string>;
  lastPong: Map<string, number>;
  heartbeatSweep: NodeJS.Timeout | null;
}

const globalForRuntime = globalThis as unknown as { __dialbridgeRuntime?: DialbridgeRuntime };

export function getRuntime(): DialbridgeRuntime {
  if (!globalForRuntime.__dialbridgeRuntime) {
    globalForRuntime.__dialbridgeRuntime = {
      io: null,
      queues: new Map(),
      calls: new Map(),
      callByUser: new Map(),
      incoming: new Map(),
      onlineAgents: new Map(),
      roomByUser: new Map(),
      lastPong: new Map(),
      heartbeatSweep: null,
    };
  }
  return globalForRuntime.__dialbridgeRuntime;
}

export function getQueueRuntime(userId: string): QueueRuntime {
  const runtime = getRuntime();
  let queue = runtime.queues.get(userId);
  if (!queue) {
    queue = {
      status: "idle",
      error: null,
      consecutiveFailures: 0,
      currentItemId: null,
      settings: null,
      loopRunning: false,
      wake: null,
      gapTimer: null,
    };
    runtime.queues.set(userId, queue);
  }
  return queue;
}

export function setIO(io: SocketIOServer): void {
  getRuntime().io = io;
}

export function getIO(): SocketIOServer | null {
  return getRuntime().io;
}

export function roomKey(roomId: string): string {
  return `room:${roomId}`;
}

export function agentRoomKey(userId: string): string {
  return `agent:${userId}`;
}

export function userRoomKey(userId: string): string {
  return `user:${userId}`;
}

/** Resolve and cache the room id for a user. */
export async function resolveRoomId(userId: string): Promise<string | null> {
  const runtime = getRuntime();
  const cached = runtime.roomByUser.get(userId);
  if (cached) return cached;
  const room = await prisma.room.findUnique({ where: { userId }, select: { roomId: true } });
  if (!room) return null;
  runtime.roomByUser.set(userId, room.roomId);
  return room.roomId;
}

/** Send an event to every dashboard socket in the user's room. */
export async function emitToUserRoom(userId: string, event: string, payload: unknown): Promise<void> {
  const io = getIO();
  if (!io) return;
  const roomId = await resolveRoomId(userId);
  if (!roomId) return;
  io.to(roomKey(roomId)).emit(event, payload);
}

/** Send a command to the user's paired Android agent(s). */
export function emitToAgents(userId: string, event: string, payload: unknown): boolean {
  const io = getIO();
  if (!io || !getRuntime().onlineAgents.has(userId)) return false;
  io.of("/agent").to(agentRoomKey(userId)).emit(event, payload);
  return true;
}

export function hasOnlineAgent(userId: string): boolean {
  return getRuntime().onlineAgents.has(userId);
}
