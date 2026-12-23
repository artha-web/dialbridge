import { NextResponse, type NextRequest } from "next/server";
import { ApiError, errorResponse, requireUser } from "@/lib/auth";
import { dialerCallSchema, zodMessage } from "@/lib/validation";
import { checkContactCallable, countCallsToday } from "@/lib/compliance";
import { LIMITS } from "@/lib/constants";
import { beginCall, toCallUpdate } from "@/lib/queue-engine";
import { hasOnlineAgent } from "@/lib/realtime";

/** Place a direct call to ONE consented contact. */
export async function POST(req: NextRequest): Promise<NextResponse> {
  try {
    const session = requireUser(req);
    const body: unknown = await req.json().catch(() => null);
    const parsed = dialerCallSchema.safeParse(body);
    if (!parsed.success) throw new ApiError(400, zodMessage(parsed.error));
    const input = parsed.data;

    const { reason } = await checkContactCallable(session.userId, input.phone);
    if (reason) throw new ApiError(403, `Call blocked: ${reason}`);

    if (!hasOnlineAgent(session.userId)) {
      throw new ApiError(409, "Phone is offline. Pair and connect the Android agent first.");
    }
    const usedToday = await countCallsToday(session.userId);
    if (usedToday >= LIMITS.DAILY_CALL_LIMIT) {
      throw new ApiError(429, `Daily limit of ${LIMITS.DAILY_CALL_LIMIT} calls reached. Try again tomorrow.`);
    }

    try {
      const call = await beginCall(session.userId, {
        phone: input.phone,
        audioId: input.audioId ?? null,
        autoPlay: input.autoPlay,
        playDelaySec: input.playDelaySec,
        autoCutSec: input.autoCutSec,
        ringTimeoutSec: input.ringTimeoutSec,
        simSlot: input.simSlot,
        route: input.route,
        source: "dialer",
      });
      return NextResponse.json({ call: toCallUpdate(call) }, { status: 202 });
    } catch (error) {
      throw new ApiError(409, error instanceof Error ? error.message : "Could not start the call");
    }
  } catch (error) {
    return errorResponse(error);
  }
}
