import { NextResponse, type NextRequest } from "next/server";
import { errorResponse, requireUser } from "@/lib/auth";
import { getQueueSnapshot, pauseQueue } from "@/lib/queue-engine";

export async function POST(req: NextRequest): Promise<NextResponse> {
  try {
    const session = requireUser(req);
    await pauseQueue(session.userId, "Paused by user");
    return NextResponse.json(await getQueueSnapshot(session.userId));
  } catch (error) {
    return errorResponse(error);
  }
}
