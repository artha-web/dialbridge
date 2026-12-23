import { NextResponse, type NextRequest } from "next/server";
import { errorResponse, requireUser } from "@/lib/auth";
import { clearCompletedItems, getQueueSnapshot } from "@/lib/queue-engine";

/** Remove finished items (completed, failed, no answer, busy, rejected). */
export async function POST(req: NextRequest): Promise<NextResponse> {
  try {
    const session = requireUser(req);
    const removed = await clearCompletedItems(session.userId);
    return NextResponse.json({ removed, snapshot: await getQueueSnapshot(session.userId) });
  } catch (error) {
    return errorResponse(error);
  }
}
