import { NextResponse, type NextRequest } from "next/server";
import { ApiError, errorResponse, requireUser } from "@/lib/auth";
import { queueStartSchema, zodMessage } from "@/lib/validation";
import { startQueue } from "@/lib/queue-engine";

/** Start the queue. Requires an explicit consent confirmation in the body. */
export async function POST(req: NextRequest): Promise<NextResponse> {
  try {
    const session = requireUser(req);
    const body: unknown = await req.json().catch(() => null);
    const parsed = queueStartSchema.safeParse(body);
    if (!parsed.success) throw new ApiError(400, zodMessage(parsed.error));
    const input = parsed.data;

    try {
      const snapshot = await startQueue(session.userId, {
        audioId: input.audioId ?? null,
        simSlot: input.simSlot,
        playDelaySec: input.playDelaySec,
        autoCutSec: input.autoCutSec,
        ringTimeoutSec: input.ringTimeoutSec,
        gapSec: input.gapSec,
        route: "phone_speaker",
      });
      return NextResponse.json(snapshot, { status: 202 });
    } catch (error) {
      throw new ApiError(400, error instanceof Error ? error.message : "Could not start the queue");
    }
  } catch (error) {
    return errorResponse(error);
  }
}
