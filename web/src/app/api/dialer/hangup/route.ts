import { NextResponse, type NextRequest } from "next/server";
import { ApiError, errorResponse, requireUser } from "@/lib/auth";
import { hangupActiveCall } from "@/lib/queue-engine";

/** End the current outgoing call. */
export async function POST(req: NextRequest): Promise<NextResponse> {
  try {
    const session = requireUser(req);
    try {
      await hangupActiveCall(session.userId);
    } catch (error) {
      throw new ApiError(409, error instanceof Error ? error.message : "No active call");
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
