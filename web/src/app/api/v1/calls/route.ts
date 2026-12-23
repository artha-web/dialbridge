import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { ApiError, errorResponse } from "@/lib/auth";
import { corsPreflight, requireApiKey } from "@/lib/api-auth";
import { E164_REGEX, v1CallsSchema, zodMessage } from "@/lib/validation";
import { LIMITS } from "@/lib/constants";
import { randomId } from "@/lib/crypto";
import { maskPhone } from "@/lib/mask";
import { contactRejectionReason, logConsent, remainingDailyCalls } from "@/lib/compliance";
import { getQueueSnapshot, startQueue } from "@/lib/queue-engine";
import { hasOnlineAgent } from "@/lib/realtime";

export const dynamic = "force-dynamic";

export function OPTIONS(): NextResponse {
  return corsPreflight();
}

/**
 * POST /api/v1/calls
 * Body: { numbers: string[], audioUrl?, audioId?, simSlot?, playDelay?, autoCutSec?, gapSec? }
 * Queues consented numbers and starts the queue on the paired phone.
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  try {
    const ctx = await requireApiKey(req);
    const body: unknown = await req.json().catch(() => null);
    const parsed = v1CallsSchema.safeParse(body);
    if (!parsed.success) throw new ApiError(400, zodMessage(parsed.error));
    const input = parsed.data;

    const snapshot = await getQueueSnapshot(ctx.userId);
    if (snapshot.status === "running") {
      throw new ApiError(409, "A queue is already running for this account");
    }
    if (!hasOnlineAgent(ctx.userId)) {
      throw new ApiError(409, "Phone is offline. Connect the Android agent first.");
    }

    const rejected: { maskedPhone: string; reason: string }[] = [];
    const seen = new Set<string>();
    const valid: string[] = [];
    for (const raw of input.numbers) {
      const normalized = String(raw).trim().replace(/[\s\-()]/g, "");
      if (!E164_REGEX.test(normalized)) {
        rejected.push({ maskedPhone: String(raw).slice(0, 24), reason: "Invalid E.164 format" });
        continue;
      }
      if (seen.has(normalized)) continue;
      seen.add(normalized);
      valid.push(normalized);
    }

    let audioId: string | null = input.audioId ?? null;
    if (audioId) {
      const audio = await prisma.audioFile.findFirst({ where: { id: audioId, userId: ctx.userId } });
      if (!audio) throw new ApiError(404, "Audio file not found");
    }
    const audioUrl: string | null = input.audioUrl ?? null;
    let audioFileName: string | null = null;
    if (audioUrl) {
      try {
        const parsedUrl = new URL(audioUrl);
        audioFileName = decodeURIComponent(parsedUrl.pathname.split("/").pop() || "audio");
      } catch {
        throw new ApiError(400, "audioUrl is not a valid URL");
      }
    }

    const contacts = await prisma.contact.findMany({
      where: { userId: ctx.userId, phone: { in: valid } },
      select: { phone: true, consent: true, isOptedOut: true, isDND: true },
    });
    const contactByPhone = new Map(contacts.map((c) => [c.phone, c]));

    const callable: string[] = [];
    for (const phone of valid) {
      const reason = contactRejectionReason(contactByPhone.get(phone) ?? null);
      if (reason) rejected.push({ maskedPhone: maskPhone(phone), reason });
      else callable.push(phone);
    }
    if (callable.length === 0) {
      return NextResponse.json({ error: "No callable numbers", rejected }, { status: 422 });
    }
    if (snapshot.summary.pending + callable.length > LIMITS.MAX_QUEUE_ITEMS) {
      throw new ApiError(400, `Queue limit: maximum ${LIMITS.MAX_QUEUE_ITEMS} pending numbers per queue`);
    }
    const remaining = await remainingDailyCalls(ctx.userId);
    if (remaining <= 0) {
      throw new ApiError(429, `Daily limit of ${LIMITS.DAILY_CALL_LIMIT} calls reached`);
    }

    const queueId = `q_${randomId(6)}`;
    for (const phone of callable) {
      await prisma.callQueueItem.create({
        data: { userId: ctx.userId, queueId, phone, status: "PENDING", audioFileId: audioId },
      });
      await logConsent(ctx.userId, phone, "QUEUED", "api_v1");
    }

    try {
      const started = await startQueue(ctx.userId, {
        queueId,
        audioId,
        audioUrl,
        audioFileName,
        simSlot: input.simSlot,
        playDelaySec: input.playDelay,
        autoCutSec: input.autoCutSec,
        ringTimeoutSec: input.ringTimeoutSec,
        gapSec: input.gapSec,
        route: "phone_speaker",
      });
      return NextResponse.json(
        {
          queued: callable.length,
          queueId,
          rejected,
          status: started.status,
          dailyRemaining: Math.max(0, remaining - callable.length),
        },
        { status: 202 },
      );
    } catch (error) {
      throw new ApiError(409, error instanceof Error ? error.message : "Could not start the queue");
    }
  } catch (error) {
    return errorResponse(error);
  }
}
