import { NextResponse, type NextRequest } from "next/server";
import { errorResponse, requireUser } from "@/lib/auth";
import { queryLogs } from "@/lib/logs-service";

export const dynamic = "force-dynamic";

/** Paged call log. Numbers are masked after 24 hours. */
export async function GET(req: NextRequest): Promise<NextResponse> {
  try {
    const session = requireUser(req);
    const params = req.nextUrl.searchParams;
    const page = await queryLogs(session.userId, {
      from: params.get("from"),
      to: params.get("to"),
      status: params.get("status"),
      q: params.get("q"),
      page: Number(params.get("page") ?? "1") || 1,
      pageSize: 20,
    });
    return NextResponse.json(page);
  } catch (error) {
    return errorResponse(error);
  }
}
