import crypto from "node:crypto";
import { prisma } from "./prisma";
import { LIMITS } from "./constants";
import { maskPhone } from "./mask";
import { contactRejectionReason, countCallsToday, isOptOutMessage, logConsent, remainingDailyCalls } from "./compliance";
import {
  CALL_END_STATUSES,
  emitToAgents,
  emitToUserRoom,
  getQueueRuntime,
  getRuntime,
  hasOnlineAgent,
  type ActiveCall,
  type AudioRoute,
  type CallEndStatus,
  type CallResult,
  type CallState,
  type QueueSettings,
} from "./realtime";
import { fireWebhook } from "./webhooks";
import { createSignedAudioUrl, serverOrigin } from "./audio";

// ---------------------------------------------------------------------------
// View types (shared with the browser through JSON responses and sockets)
// ---------------------------------------------------------------------------

export interface QueueItemView {
  id: string;
  queueId: string;
  maskedPhone: string;
  status: string;
  durationSec: number;
  error: string | null;
  audioFileName: string | null;
  createdAt: string;
}

export interface QueueSettingsView {
  queueId: string;
  audioId: string | null;
  audioFileName: string | null;
  simSlot: number;
  playDelaySec: number;
  autoCutSec: number;
  ringTimeoutSec: number;
  gapSec: number;
}

export interface QueueSummary {
  total: number;
  pending: number;
  completed: number;
  failed: number;
  rejected: number;
}

export interface CallUpdate {
  callId: string;
  maskedPhone: string;
  status: CallState;
  result: CallEndStatus | null;
  durationSec: number;
  startedAt: string;
  source: string;
  audioFileName: string | null;
}

export interface QueueSnapshot {
  status: "idle" | "running" | "paused" | "stopped";
  error: string | null;
  consecutiveFailures: number;
  settings: QueueSettingsView | null;
  summary: QueueSummary;
  items: QueueItemView[];
  currentCall: CallUpdate | null;
  callsToday: number;
  dailyLimit: number;
}

const TERMINAL_STATUSES = ["COMPLETED", "FAILED", "NO_ANSWER", "BUSY", "REJECTED"];

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function isEndStatus(value: unknown): value is CallEndStatus {
  return typeof value === "string" && (CALL_END_STATUSES as readonly string[]).includes(value);
}

function isCallState(value: unknown): value is CallState {
  return value === "DIALING" || value === "RINGING" || value === "PLAYING" || value === "ENDED";
}

function normalizeEndStatus(value: unknown, fallback: CallEndStatus = "FAILED"): CallEndStatus {
  return isEndStatus(value) ? value : fallback;
}

function newCallId(): string {
  return `call_${crypto.randomBytes(8).toString("hex")}`;
}

function clampDuration(value: number): number {
  return Math.min(3600, Math.max(0, Math.round(value)));
}

export function toCallUpdate(
  call: ActiveCall,
  result: CallEndStatus | null = null,
  durationSec = 0,
): CallUpdate {
  return {
    callId: call.callId,
    maskedPhone: maskPhone(call.phone),
    status: call.status,
    result,
    durationSec,
    startedAt: new Date(call.startedAt).toISOString(),
    source: call.source,
    audioFileName: call.audioFileName,
  };
}

export function getActiveCallForUser(userId: string): ActiveCall | null {
  const runtime = getRuntime();
  const callId = runtime.callByUser.get(userId);
  if (!callId) return null;
  return runtime.calls.get(callId) ?? null;
}

// ---------------------------------------------------------------------------
// Outgoing calls
// ---------------------------------------------------------------------------

export interface DialOptions {
  phone: string;
  audioId?: string | null;
  audioUrl?: string | null;
  audioFileName?: string | null;
  autoPlay: boolean;
  playDelaySec: number;
  autoCutSec: number;
  ringTimeoutSec: number;
  simSlot: number;
  route: AudioRoute;
  source: "dialer" | "queue" | "api";
  queueItemId?: string | null;
  queueId?: string | null;
}

export async function beginCall(userId: string, options: DialOptions): Promise<ActiveCall> {
  const runtime = getRuntime();
  if (runtime.callByUser.has(userId)) {
    throw new Error("A call is already in progress. End it before starting another one.");
  }
  if (!hasOnlineAgent(userId)) {
    throw new Error("Phone is offline. Pair and connect the Android agent first.");
  }

  let audioUrl: string | null = options.audioUrl ?? null;
  let audioFileName: string | null = options.audioFileName ?? null;
  if (!audioUrl && options.audioId) {
    const audio = await prisma.audioFile.findFirst({ where: { id: options.audioId, userId } });
    if (!audio) throw new Error("Audio file not found");
    audioFileName = audio.fileName;
    audioUrl = createSignedAudioUrl(audio.id, userId, serverOrigin());
  }

  const callId = newCallId();
  const call: ActiveCall = {
    callId,
    userId,
    phone: options.phone,
    status: "DIALING",
    startedAt: Date.now(),
    source: options.source,
    audioFileName,
    queueItemId: options.queueItemId ?? null,
    queueId: options.queueId ?? null,
    timeout: null,
    resolve: null,
    result: null,
    settled: false,
  };

  runtime.calls.set(callId, call);
  runtime.callByUser.set(userId, callId);

  const sent = emitToAgents(userId, "DIAL", {
    callId,
    phone: options.phone,
    audioUrl,
    autoPlay: options.autoPlay,
    playDelaySec: options.playDelaySec,
    autoCutSec: options.autoCutSec,
    ringTimeoutSec: options.ringTimeoutSec,
    simSlot: options.simSlot,
    route: options.route,
  });
  if (!sent) {
    runtime.calls.delete(callId);
    runtime.callByUser.delete(userId);
    throw new Error("Phone is offline. Pair and connect the Android agent first.");
  }

  // Safety net: if the phone never reports back, close the call as NO_ANSWER.
  const safetyMs = (options.ringTimeoutSec + options.autoCutSec + 60) * 1000;
  call.timeout = setTimeout(() => {
    emitToAgents(userId, "HANGUP", { callId });
    const durationSec = clampDuration((Date.now() - call.startedAt) / 1000);
    void finalizeCall(call, { callId, durationSec, status: "NO_ANSWER" });
  }, safetyMs);
  call.timeout.unref?.();

  await emitToUserRoom(userId, "call:update", toCallUpdate(call));
  void fireWebhook(userId, "call.started", {
    callId,
    phone: maskPhone(options.phone),
    source: options.source,
    audioFileName,
  });

  return call;
}

export function waitForCallEnd(call: ActiveCall): Promise<CallResult> {
  return new Promise<CallResult>((resolve) => {
    if (call.settled && call.result) {
      resolve(call.result);
      return;
    }
    call.resolve = resolve;
  });
}

async function finalizeCall(call: ActiveCall, result: CallResult): Promise<void> {
  if (call.settled) return;
  call.settled = true;
  call.result = result;
  const runtime = getRuntime();
  if (call.timeout) clearTimeout(call.timeout);
  call.timeout = null;
  call.status = "ENDED";
  runtime.calls.delete(call.callId);
  if (runtime.callByUser.get(call.userId) === call.callId) {
    runtime.callByUser.delete(call.userId);
  }

  try {
    const device = await prisma.device.findFirst({
      where: { userId: call.userId },
      orderBy: { lastHeartbeatAt: "desc" },
      select: { deviceName: true },
    });
    await prisma.callLog.create({
      data: {
        userId: call.userId,
        phone: call.phone,
        direction: "OUT",
        status: result.status,
        durationSec: result.durationSec,
        audioFileName: call.audioFileName,
        deviceName: device?.deviceName ?? null,
        startedAt: new Date(call.startedAt),
        endedAt: new Date(),
      },
    });
    await logConsent(call.userId, call.phone, "CALL", call.source);
    if (call.queueItemId) {
      await prisma.callQueueItem
        .update({
          where: { id: call.queueItemId },
          data: {
            status: result.status,
            durationSec: result.durationSec,
            error: result.status === "COMPLETED" ? null : result.status,
          },
        })
        .catch(() => undefined);
    }
  } catch (error) {
    console.error("[call] failed to save call log:", error instanceof Error ? error.message : "unknown");
  }

  await emitToUserRoom(call.userId, "call:update", toCallUpdate(call, result.status, result.durationSec));
  await emitToUserRoom(call.userId, "logs:update", { at: Date.now() });
  if (call.queueItemId) await emitQueueUpdate(call.userId);
  void fireWebhook(call.userId, "call.ended", {
    callId: call.callId,
    phone: maskPhone(call.phone),
    status: result.status,
    durationSec: result.durationSec,
    source: call.source,
  });

  call.resolve?.(result);
}

/** Handle CALL_ENDED from the Android agent. Also closes incoming calls. */
export async function handleCallEnded(
  userId: string,
  raw: { callId?: unknown; durationSec?: unknown; status?: unknown },
): Promise<void> {
  const runtime = getRuntime();
  const callId = typeof raw.callId === "string" ? raw.callId : "";
  const call = callId ? runtime.calls.get(callId) : undefined;

  if (call) {
    if (call.userId !== userId) {
      console.warn("[call] ignored CALL_ENDED for another user's call");
      return;
    }
    const computed = clampDuration((Date.now() - call.startedAt) / 1000);
    const reported =
      typeof raw.durationSec === "number" && Number.isFinite(raw.durationSec)
        ? clampDuration(raw.durationSec)
        : computed;
    const status = normalizeEndStatus(raw.status);
    await finalizeCall(call, {
      callId: call.callId,
      durationSec: reported > 0 ? reported : computed,
      status,
    });
    return;
  }

  const incoming = runtime.incoming.get(userId);
  if (incoming && callId === incoming.callId) {
    runtime.incoming.delete(userId);
    const durationSec = clampDuration((Date.now() - incoming.startedAt) / 1000);
    const status = normalizeEndStatus(raw.status, "COMPLETED");
    try {
      const device = await prisma.device.findFirst({
        where: { userId },
        orderBy: { lastHeartbeatAt: "desc" },
        select: { deviceName: true },
      });
      await prisma.callLog.create({
        data: {
          userId,
          phone: incoming.number,
          direction: "IN",
          status,
          durationSec,
          audioFileName: null,
          deviceName: device?.deviceName ?? null,
          startedAt: new Date(incoming.startedAt),
          endedAt: new Date(),
        },
      });
    } catch (error) {
      console.error("[call] failed to save incoming log:", error instanceof Error ? error.message : "unknown");
    }
    await emitToUserRoom(userId, "incoming_call", null);
    await emitToUserRoom(userId, "logs:update", { at: Date.now() });
  }
}

/** Handle CALL_STATE updates (DIALING / RINGING / PLAYING / ENDED) from the agent. */
export async function handleCallState(
  userId: string,
  raw: { callId?: unknown; state?: unknown },
): Promise<void> {
  const callId = typeof raw.callId === "string" ? raw.callId : "";
  if (!callId) return;
  const call = getRuntime().calls.get(callId);
  if (!call || call.userId !== userId || call.settled) return;
  if (!isCallState(raw.state)) return;
  if (call.status === raw.state) return;
  call.status = raw.state;
  await emitToUserRoom(userId, "call:update", toCallUpdate(call));
}

/** Handle INCOMING_CALL from the agent. */
export async function handleIncomingCall(
  userId: string,
  raw: { number?: unknown; callId?: unknown },
): Promise<void> {
  const number = typeof raw.number === "string" && /^\+[1-9]\d{7,14}$/.test(raw.number.replace(/[\s\-()]/g, ""))
    ? raw.number.replace(/[\s\-()]/g, "")
    : "Unknown";
  // The agent generates the id for its ringing call so CALL_ENDED can be matched.
  const supplied = typeof raw.callId === "string" && /^(inc_|call_)[a-z0-9]{6,32}$/.test(raw.callId) ? raw.callId : null;
  const state = {
    callId: supplied ?? `inc_${crypto.randomBytes(6).toString("hex")}`,
    number,
    startedAt: Date.now(),
  };
  getRuntime().incoming.set(userId, state);
  const view = {
    callId: state.callId,
    maskedPhone: number === "Unknown" ? "Unknown caller" : maskPhone(number),
    startedAt: new Date(state.startedAt).toISOString(),
  };
  await emitToUserRoom(userId, "incoming_call", view);
  if (number !== "Unknown") {
    void fireWebhook(userId, "call.incoming", { phone: maskPhone(number) });
  }
}

/** Dashboard pressed Answer on the incoming call card. */
export async function answerIncomingCall(userId: string): Promise<void> {
  const incoming = getRuntime().incoming.get(userId);
  if (!incoming) throw new Error("No incoming call");
  if (!emitToAgents(userId, "ANSWER", { callId: incoming.callId })) {
    throw new Error("Phone is offline");
  }
  await emitToUserRoom(userId, "incoming_call", {
    callId: incoming.callId,
    maskedPhone: incoming.number === "Unknown" ? "Unknown caller" : maskPhone(incoming.number),
    startedAt: new Date(incoming.startedAt).toISOString(),
    answered: true,
  });
}

/** Dashboard pressed Reject on the incoming call card. */
export async function rejectIncomingCall(userId: string): Promise<void> {
  const runtime = getRuntime();
  const incoming = runtime.incoming.get(userId);
  if (!incoming) throw new Error("No incoming call");
  emitToAgents(userId, "HANGUP", { callId: incoming.callId });
  runtime.incoming.delete(userId);
  await emitToUserRoom(userId, "incoming_call", null);
  if (incoming.number !== "Unknown") {
    await prisma.callLog
      .create({
        data: {
          userId,
          phone: incoming.number,
          direction: "IN",
          status: "REJECTED",
          durationSec: 0,
          startedAt: new Date(incoming.startedAt),
          endedAt: new Date(),
        },
      })
      .catch(() => undefined);
    await emitToUserRoom(userId, "logs:update", { at: Date.now() });
  }
}

/** Dashboard pressed End Call on an outgoing call. */
export async function hangupActiveCall(userId: string): Promise<void> {
  const call = getActiveCallForUser(userId);
  if (!call) throw new Error("No active call");
  if (!emitToAgents(userId, "HANGUP", { callId: call.callId })) {
    await finalizeCall(call, {
      callId: call.callId,
      durationSec: clampDuration((Date.now() - call.startedAt) / 1000),
      status: "FAILED",
    });
  }
}

// ---------------------------------------------------------------------------
// Device state
// ---------------------------------------------------------------------------

export interface DeviceView {
  id: string;
  deviceName: string;
  model: string;
  androidVersion: string;
  battery: number;
  simSlot: number;
  dialerRole: string;
  isOnline: boolean;
  lastHeartbeatAt: string | null;
  createdAt: string;
}

export async function getDeviceViews(userId: string): Promise<DeviceView[]> {
  const devices = await prisma.device.findMany({ where: { userId }, orderBy: { createdAt: "desc" } });
  const online = getRuntime().onlineAgents;
  return devices.map((device) => ({
    id: device.id,
    deviceName: device.deviceName,
    model: device.model,
    androidVersion: device.androidVersion,
    battery: device.battery,
    simSlot: device.simSlot,
    dialerRole: device.dialerRole,
    isOnline: online.get(userId)?.deviceId === device.id,
    lastHeartbeatAt: device.lastHeartbeatAt ? device.lastHeartbeatAt.toISOString() : null,
    createdAt: device.createdAt.toISOString(),
  }));
}

export async function emitDeviceUpdate(userId: string): Promise<void> {
  const devices = await getDeviceViews(userId);
  await emitToUserRoom(userId, "device:update", { devices });
}

export async function handleHeartbeat(
  userId: string,
  raw: { battery?: unknown; dialerRole?: unknown },
): Promise<void> {
  const data: { battery?: number; dialerRole?: string; lastHeartbeatAt: Date } = {
    lastHeartbeatAt: new Date(),
  };
  if (typeof raw.battery === "number" && Number.isFinite(raw.battery)) {
    data.battery = Math.min(100, Math.max(0, Math.round(raw.battery)));
  }
  if (typeof raw.dialerRole === "string") {
    data.dialerRole = raw.dialerRole === "Default" ? "Default" : "Not Default";
  }
  const agent = getRuntime().onlineAgents.get(userId);
  if (!agent) return;
  await prisma.device.update({ where: { id: agent.deviceId }, data }).catch(() => undefined);
  await emitDeviceUpdate(userId);
}

/** Called when an agent socket disconnects. Cleans up the call and pauses the queue. */
export async function handleAgentDisconnect(userId: string, socketId: string): Promise<void> {
  const runtime = getRuntime();
  const agent = runtime.onlineAgents.get(userId);
  if (!agent || agent.socketId !== socketId) return;
  runtime.onlineAgents.delete(userId);

  await prisma.device
    .updateMany({ where: { userId, socketId }, data: { isOnline: false, socketId: null } })
    .catch(() => undefined);

  const call = getActiveCallForUser(userId);
  if (call) {
    await finalizeCall(call, {
      callId: call.callId,
      durationSec: clampDuration((Date.now() - call.startedAt) / 1000),
      status: "FAILED",
    });
  }
  const incoming = runtime.incoming.get(userId);
  if (incoming) {
    runtime.incoming.delete(userId);
    await emitToUserRoom(userId, "incoming_call", null);
  }
  const queue = getQueueRuntime(userId);
  if (queue.status === "running") {
    await pauseQueue(userId, "Phone disconnected. Reconnect the Android agent, then resume the queue.");
  }
  await emitDeviceUpdate(userId);
}

// ---------------------------------------------------------------------------
// SMS events
// ---------------------------------------------------------------------------

export async function handleIncomingSms(userId: string, raw: { from?: unknown; body?: unknown }): Promise<void> {
  const from = typeof raw.from === "string" ? raw.from.trim().replace(/[\s\-()]/g, "") : "";
  const body = typeof raw.body === "string" ? raw.body.trim().slice(0, 1000) : "";
  if (!/^\+[1-9]\d{7,14}$/.test(from) || !body) return;

  await prisma.smsMessage.create({
    data: { userId, phone: from, direction: "IN", body, status: "RECEIVED" },
  });

  if (isOptOutMessage(body)) {
    const contact = await prisma.contact.findUnique({ where: { userId_phone: { userId, phone: from } } });
    if (contact) {
      await prisma.contact.update({ where: { id: contact.id }, data: { isOptedOut: true } });
    }
    await logConsent(userId, from, "OPT_OUT", "sms_reply");
    void fireWebhook(userId, "sms.optout", { phone: maskPhone(from), message: body });
    await emitToUserRoom(userId, "contacts:update", { at: Date.now() });
  } else {
    void fireWebhook(userId, "sms.received", { phone: maskPhone(from), message: body });
  }

  await emitToUserRoom(userId, "sms:update", { at: Date.now() });
}

export async function handleSmsSent(userId: string, raw: { smsId?: unknown; status?: unknown }): Promise<void> {
  const smsId = typeof raw.smsId === "string" ? raw.smsId : "";
  if (!smsId) return;
  const status = raw.status === "FAILED" ? "FAILED" : "SENT";
  await prisma.smsMessage
    .updateMany({ where: { id: smsId, userId }, data: { status } })
    .catch(() => undefined);
  await emitToUserRoom(userId, "sms:update", { at: Date.now() });
}

// ---------------------------------------------------------------------------
// Queue engine
// ---------------------------------------------------------------------------

function countSummary(items: { status: string }[]): QueueSummary {
  const summary: QueueSummary = { total: items.length, pending: 0, completed: 0, failed: 0, rejected: 0 };
  for (const item of items) {
    if (item.status === "PENDING") summary.pending += 1;
    else if (item.status === "COMPLETED") summary.completed += 1;
    else if (item.status === "REJECTED") summary.rejected += 1;
    else if (TERMINAL_STATUSES.includes(item.status)) summary.failed += 1;
  }
  return summary;
}

export async function getQueueSnapshot(userId: string): Promise<QueueSnapshot> {
  const rt = getQueueRuntime(userId);
  const [items, callsToday] = await Promise.all([
    prisma.callQueueItem.findMany({
      where: { userId },
      orderBy: { createdAt: "asc" },
      include: { audioFile: { select: { fileName: true } } },
    }),
    countCallsToday(userId),
  ]);
  const active = getActiveCallForUser(userId);
  const settings: QueueSettingsView | null = rt.settings
    ? {
        queueId: rt.settings.queueId,
        audioId: rt.settings.audioId,
        audioFileName: rt.settings.audioFileName,
        simSlot: rt.settings.simSlot,
        playDelaySec: rt.settings.playDelaySec,
        autoCutSec: rt.settings.autoCutSec,
        ringTimeoutSec: rt.settings.ringTimeoutSec,
        gapSec: rt.settings.gapSec,
      }
    : null;
  return {
    status: rt.status,
    error: rt.error,
    consecutiveFailures: rt.consecutiveFailures,
    settings,
    summary: countSummary(items),
    items: items.map((item) => ({
      id: item.id,
      queueId: item.queueId,
      maskedPhone: maskPhone(item.phone),
      status: item.status,
      durationSec: item.durationSec,
      error: item.error,
      audioFileName: item.audioFile?.fileName ?? null,
      createdAt: item.createdAt.toISOString(),
    })),
    currentCall: active ? toCallUpdate(active) : null,
    callsToday,
    dailyLimit: LIMITS.DAILY_CALL_LIMIT,
  };
}

export async function emitQueueUpdate(userId: string): Promise<void> {
  const snapshot = await getQueueSnapshot(userId);
  await emitToUserRoom(userId, "queue:update", snapshot);
}

function interruptibleSleep(userId: string, ms: number): Promise<void> {
  const rt = getQueueRuntime(userId);
  return new Promise((resolve) => {
    if (rt.status !== "running") {
      resolve();
      return;
    }
    const done = (): void => {
      if (rt.gapTimer) clearTimeout(rt.gapTimer);
      rt.gapTimer = null;
      rt.wake = null;
      resolve();
    };
    rt.wake = done;
    rt.gapTimer = setTimeout(done, ms);
    rt.gapTimer.unref?.();
  });
}

async function finishQueue(userId: string): Promise<void> {
  const rt = getQueueRuntime(userId);
  rt.status = "idle";
  rt.error = null;
  rt.settings = null;
  rt.consecutiveFailures = 0;
  const summary = await getQueueSnapshot(userId);
  void fireWebhook(userId, "queue.completed", {
    total: summary.summary.total,
    completed: summary.summary.completed,
    failed: summary.summary.failed,
    rejected: summary.summary.rejected,
  });
}

export async function startQueue(
  userId: string,
  input: {
    queueId?: string;
    audioId: string | null;
    audioUrl?: string | null;
    audioFileName?: string | null;
    simSlot: number;
    playDelaySec: number;
    autoCutSec: number;
    ringTimeoutSec: number;
    gapSec: number;
    route: AudioRoute;
  },
): Promise<QueueSnapshot> {
  const rt = getQueueRuntime(userId);
  if (rt.loopRunning || rt.status === "running") {
    throw new Error("Queue is already running");
  }
  const pending = await prisma.callQueueItem.count({ where: { userId, status: "PENDING" } });
  if (pending === 0) throw new Error("Queue is empty. Add consented numbers first.");
  if (pending > LIMITS.MAX_QUEUE_ITEMS) {
    throw new Error(`Queue has ${pending} pending numbers. The maximum is ${LIMITS.MAX_QUEUE_ITEMS} per queue.`);
  }
  if (!hasOnlineAgent(userId)) {
    throw new Error("Phone is offline. Pair and connect the Android agent first.");
  }
  const remaining = await remainingDailyCalls(userId);
  if (remaining <= 0) {
    throw new Error(`Daily limit of ${LIMITS.DAILY_CALL_LIMIT} calls reached. Try again tomorrow.`);
  }

  let audioFileName: string | null = input.audioFileName ?? null;
  let audioUrl: string | null = input.audioUrl ?? null;
  if (!audioUrl && input.audioId) {
    const audio = await prisma.audioFile.findFirst({ where: { id: input.audioId, userId } });
    if (!audio) throw new Error("Audio file not found");
    audioFileName = audio.fileName;
    audioUrl = createSignedAudioUrl(audio.id, userId, serverOrigin());
  }

  const gapSec = Math.max(LIMITS.MIN_GAP_SEC, Math.round(input.gapSec));
  const settings: QueueSettings = {
    queueId: input.queueId ?? `q_${crypto.randomBytes(6).toString("hex")}`,
    audioId: input.audioId,
    audioFileName,
    audioUrl,
    simSlot: input.simSlot,
    playDelaySec: input.playDelaySec,
    autoCutSec: input.autoCutSec,
    ringTimeoutSec: input.ringTimeoutSec,
    gapSec,
    route: input.route,
  };

  rt.settings = settings;
  rt.status = "running";
  rt.error = null;
  rt.consecutiveFailures = 0;

  await emitQueueUpdate(userId);
  void runQueueLoop(userId);
  return getQueueSnapshot(userId);
}

export async function pauseQueue(userId: string, reason: string): Promise<void> {
  const rt = getQueueRuntime(userId);
  if (rt.status !== "running") return;
  rt.status = "paused";
  rt.error = reason;
  rt.wake?.();
  await emitQueueUpdate(userId);
  void fireWebhook(userId, "queue.paused", { reason });
}

export async function resumeQueue(userId: string): Promise<QueueSnapshot> {
  const rt = getQueueRuntime(userId);
  if (rt.status !== "paused") throw new Error("Queue is not paused");
  if (!rt.settings) throw new Error("Queue settings are missing. Start the queue again.");
  if (!hasOnlineAgent(userId)) throw new Error("Phone is offline. Pair and connect the Android agent first.");
  const remaining = await remainingDailyCalls(userId);
  if (remaining <= 0) throw new Error(`Daily limit of ${LIMITS.DAILY_CALL_LIMIT} calls reached. Try again tomorrow.`);
  rt.status = "running";
  rt.error = null;
  rt.consecutiveFailures = 0;
  await emitQueueUpdate(userId);
  void runQueueLoop(userId);
  return getQueueSnapshot(userId);
}

export async function stopQueue(userId: string): Promise<void> {
  const rt = getQueueRuntime(userId);
  if (rt.status === "idle" && !rt.loopRunning) return;
  rt.status = "stopped";
  rt.error = null;
  rt.wake?.();
  const call = getActiveCallForUser(userId);
  if (call) emitToAgents(userId, "HANGUP", { callId: call.callId });
  await emitQueueUpdate(userId);
}

export async function clearCompletedItems(userId: string): Promise<number> {
  const result = await prisma.callQueueItem.deleteMany({
    where: { userId, status: { in: TERMINAL_STATUSES } },
  });
  await emitQueueUpdate(userId);
  return result.count;
}

export async function removeQueueItem(userId: string, itemId: string): Promise<void> {
  const item = await prisma.callQueueItem.findFirst({ where: { id: itemId, userId } });
  if (!item) throw new Error("Queue item not found");
  if (item.status === "DIALING" || item.status === "PLAYING") {
    throw new Error("Cannot remove a call that is in progress");
  }
  await prisma.callQueueItem.delete({ where: { id: item.id } });
  await emitQueueUpdate(userId);
}

export async function retryQueueItem(userId: string, itemId: string): Promise<void> {
  const item = await prisma.callQueueItem.findFirst({ where: { id: itemId, userId } });
  if (!item) throw new Error("Queue item not found");
  if (item.status === "PENDING" || item.status === "DIALING" || item.status === "PLAYING") {
    throw new Error("This number is already waiting or in progress");
  }
  const contact = await prisma.contact.findUnique({
    where: { userId_phone: { userId, phone: item.phone } },
    select: { consent: true, isOptedOut: true, isDND: true },
  });
  const reason = contactRejectionReason(contact);
  if (reason) throw new Error(`Rejected: ${reason}`);
  if (getQueueRuntime(userId).status === "paused" && !getQueueRuntime(userId).settings) {
    // Manual retry needs an active queue run; the user must press Start again.
    throw new Error("Press Start Queue to run the queue again");
  }
  await prisma.callQueueItem.update({
    where: { id: item.id },
    data: { status: "PENDING", durationSec: 0, error: null },
  });
  await emitQueueUpdate(userId);
}

async function runQueueLoop(userId: string): Promise<void> {
  const rt = getQueueRuntime(userId);
  if (rt.loopRunning) return;
  rt.loopRunning = true;

  try {
    while (rt.status === "running") {
      const item = await prisma.callQueueItem.findFirst({
        where: { userId, status: "PENDING" },
        orderBy: { createdAt: "asc" },
      });
      if (!item) {
        await finishQueue(userId);
        break;
      }
      const settings = rt.settings;
      if (!settings) {
        await pauseQueue(userId, "Queue settings are missing. Start the queue again.");
        break;
      }
      if (!hasOnlineAgent(userId)) {
        await pauseQueue(userId, "Phone went offline. Reconnect the Android agent, then resume.");
        break;
      }

      // Compliance is checked again right before every dial.
      const contact = await prisma.contact.findUnique({
        where: { userId_phone: { userId, phone: item.phone } },
        select: { consent: true, isOptedOut: true, isDND: true },
      });
      const reason = contactRejectionReason(contact);
      if (reason) {
        await prisma.callQueueItem.update({
          where: { id: item.id },
          data: { status: "REJECTED", error: reason },
        });
        await logConsent(userId, item.phone, "CALL_REJECTED", `queue:${reason}`);
        await emitQueueUpdate(userId);
        continue;
      }

      const usedToday = await countCallsToday(userId);
      if (usedToday >= LIMITS.DAILY_CALL_LIMIT) {
        await pauseQueue(userId, `Daily limit of ${LIMITS.DAILY_CALL_LIMIT} calls reached. Queue paused.`);
        break;
      }
      if (rt.status !== "running") break;

      rt.currentItemId = item.id;
      await prisma.callQueueItem.update({
        where: { id: item.id },
        data: { status: "DIALING", error: null },
      });
      await emitQueueUpdate(userId);

      let result: CallResult;
      try {
        const call = await beginCall(userId, {
          phone: item.phone,
          audioUrl: settings.audioUrl,
          audioFileName: settings.audioFileName,
          autoPlay: true,
          playDelaySec: settings.playDelaySec,
          autoCutSec: settings.autoCutSec,
          ringTimeoutSec: settings.ringTimeoutSec,
          simSlot: settings.simSlot,
          route: settings.route,
          source: "queue",
          queueItemId: item.id,
          queueId: item.queueId,
        });
        result = await waitForCallEnd(call);
      } catch (error) {
        const message = error instanceof Error ? error.message : "Call failed";
        await prisma.callQueueItem.update({
          where: { id: item.id },
          data: { status: "FAILED", error: message },
        });
        await emitQueueUpdate(userId);
        if (message.includes("offline")) {
          await pauseQueue(userId, "Phone went offline. Reconnect the Android agent, then resume.");
        }
        rt.currentItemId = null;
        break;
      }
      rt.currentItemId = null;

      if (result.status === "COMPLETED") rt.consecutiveFailures = 0;
      else rt.consecutiveFailures += 1;

      if (rt.consecutiveFailures >= LIMITS.MAX_CONSECUTIVE_FAILURES) {
        await pauseQueue(
          userId,
          `${LIMITS.MAX_CONSECUTIVE_FAILURES} calls failed in a row. Queue paused. Check the phone, SIM and audio file.`,
        );
        break;
      }
      await emitQueueUpdate(userId);
      if (rt.status !== "running") break;

      const remaining = await prisma.callQueueItem.count({ where: { userId, status: "PENDING" } });
      if (remaining === 0) {
        await finishQueue(userId);
        break;
      }
      await interruptibleSleep(userId, settings.gapSec * 1000);
    }
  } catch (error) {
    console.error("[queue] loop error:", error instanceof Error ? error.message : "unknown");
    await pauseQueue(userId, "Queue stopped because of an internal error.");
  } finally {
    rt.loopRunning = false;
    rt.currentItemId = null;
    if (rt.status === "stopped") {
      rt.status = "idle";
      rt.error = null;
      rt.settings = null;
      rt.consecutiveFailures = 0;
      await prisma.callQueueItem
        .updateMany({
          where: { userId, status: { in: ["DIALING", "PLAYING"] } },
          data: { status: "FAILED", error: "Queue stopped by user" },
        })
        .catch(() => undefined);
    }
    await emitQueueUpdate(userId).catch(() => undefined);
    if (rt.status === "running") {
      // A resume arrived while the old loop was exiting.
      void runQueueLoop(userId);
    }
  }
}

/** Called once when the server boots. */
export async function resetStaleStateOnBoot(): Promise<void> {
  await prisma.callQueueItem
    .updateMany({
      where: { status: { in: ["DIALING", "PLAYING"] } },
      data: { status: "FAILED", error: "Interrupted by server restart" },
    })
    .catch(() => undefined);
  await prisma.device
    .updateMany({ where: { isOnline: true }, data: { isOnline: false, socketId: null } })
    .catch(() => undefined);
}
