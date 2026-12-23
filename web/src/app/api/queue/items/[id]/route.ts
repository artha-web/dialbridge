import { NextResponse, type NextRequest } from "next/server";
import { ApiError, errorResponse, requireUser } from "@/lib/auth";
import { removeQueueItem, retryQueueItem } from "@/lib/queue-engine";

/** Remove one queue item. */
export async function DELETE(
  req: NextRequest,
  context: { params: { id: string } },
): Promise<NextResponse> {
  try {
    const session = requireUser(req);
    try {
      await removeQueueItem(session.userId, context.params.id);
    } catch (error) {
      throw new ApiError(409, error instanceof Error ? error.message : "Could not remove item");
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}

/** Put a finished item back in the queue as PENDING. */
export async function POST(
  req: NextRequest,
  context: { params: { id: string } },
): Promise<NextResponse> {
  try {
    const session = requireUser(req);
    try {
      await retryQueueItem(session.userId, context.params.id);
    } catch (error) {
      throw new ApiError(409, error instanceof Error ? error.message : "Could not retry item");
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
