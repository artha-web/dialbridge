import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { ApiError, errorResponse } from "@/lib/auth";
import { corsPreflight, requireApiKey } from "@/lib/api-auth";
import { v1StatusSchema, zodMessage } from "@/lib/validation";
import { getQueueSnapshot, toCallUpdate } from "@/lib/queue-engine";
import { getRuntime } from "@/lib/realtime";
import { maskPhone } from "@/lib/mask";

export const dynamic = "force-dynamic";

export function OPTIONS(): NextResponse {
  return corsPreflight();
}

/**
 * POST /api/v1/calls/status
 * Body: { callId?: string, queueId?: string } (empty body returns the queue status)
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  try {
    const ctx = await requireApiKey(req);
    const raw: unknown = await req.json().catch(() => ({}));
    const parsed = v1StatusSchema.safeParse(raw ?? {});
    if (!parsed.success) throw new ApiError(400, zodMessage(parsed.error));

    if (parsed.data.callId) {
      const call = getRuntime().calls.get(parsed.data.callId);
      if (!call || call.userId !== ctx.userId) {
        return NextResponse.json({ callId: parsed.data.callId, found: false });
      }
      return NextResponse.json({ found: true, call: toCallUpdate(call) });
    }

    if (parsed.data.queueId) {
      const items = await prisma.callQueueItem.findMany({
        where: { userId: ctx.userId, queueId: parsed.data.queueId },
        orderBy: { createdAt: "asc" },
      });
      if (items.length === 0) throw new ApiError(404, "Queue not found");
      return NextResponse.json({
        queueId: parsed.data.queueId,
        total: items.length,
        pending: items.filter((i) => i.status === "PENDING").length,
        dialing: items.filter((i) => i.status === "DIALING" || i.status === "PLAYING").length,
        completed: items.filter((i) => i.status === "COMPLETED").length,
        failed: items.filter((i) => ["FAILED", "NO_ANSWER", "BUSY"].includes(i.status)).length,
        rejected: items.filter((i) => i.status === "REJECTED").length,
        items: items.map((i) => ({
          id: i.id,
          maskedPhone: maskPhone(i.phone),
          status: i.status,
          durationSec: i.durationSec,
          error: i.error,
        })),
      });
    }

    const snapshot = await getQueueSnapshot(ctx.userId);
    return NextResponse.json({
      status: snapshot.status,
      error: snapshot.error,
      summary: snapshot.summary,
      callsToday: snapshot.callsToday,
      dailyLimit: snapshot.dailyLimit,
      currentCall: snapshot.currentCall,
    });
  } catch (error) {
    return errorResponse(error);
  }
}
