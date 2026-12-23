import { NextResponse, type NextRequest } from "next/server";
import { ApiError, errorResponse, requireUser } from "@/lib/auth";
import { resumeQueue } from "@/lib/queue-engine";

export async function POST(req: NextRequest): Promise<NextResponse> {
  try {
    const session = requireUser(req);
    try {
      return NextResponse.json(await resumeQueue(session.userId));
    } catch (error) {
      throw new ApiError(409, error instanceof Error ? error.message : "Could not resume the queue");
    }
  } catch (error) {
    return errorResponse(error);
  }
}
