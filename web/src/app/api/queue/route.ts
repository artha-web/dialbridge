import { NextResponse, type NextRequest } from "next/server";
import { errorResponse, requireUser } from "@/lib/auth";
import { getQueueSnapshot } from "@/lib/queue-engine";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest): Promise<NextResponse> {
  try {
    const session = requireUser(req);
    return NextResponse.json(await getQueueSnapshot(session.userId));
  } catch (error) {
    return errorResponse(error);
  }
}
