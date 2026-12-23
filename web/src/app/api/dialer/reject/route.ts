import { NextResponse, type NextRequest } from "next/server";
import { ApiError, errorResponse, requireUser } from "@/lib/auth";
import { rejectIncomingCall } from "@/lib/queue-engine";

/** Reject the ringing incoming call on the phone. */
export async function POST(req: NextRequest): Promise<NextResponse> {
  try {
    const session = requireUser(req);
    try {
      await rejectIncomingCall(session.userId);
    } catch (error) {
      throw new ApiError(409, error instanceof Error ? error.message : "No incoming call");
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
