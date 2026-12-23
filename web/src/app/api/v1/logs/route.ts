import { NextResponse, type NextRequest } from "next/server";
import { errorResponse } from "@/lib/auth";
import { corsPreflight, requireApiKey } from "@/lib/api-auth";
import { queryLogs } from "@/lib/logs-service";

export const dynamic = "force-dynamic";

export function OPTIONS(): NextResponse {
  return corsPreflight();
}

/**
 * GET /api/v1/logs?limit=50&page=1&status=&from=YYYY-MM-DD&to=YYYY-MM-DD
 * Numbers are masked after 24 hours.
 */
export async function GET(req: NextRequest): Promise<NextResponse> {
  try {
    const ctx = await requireApiKey(req);
    const params = req.nextUrl.searchParams;
    const limitParam = Number(params.get("limit") ?? "50");
    const pageSize = Number.isFinite(limitParam) ? Math.min(200, Math.max(1, Math.round(limitParam))) : 50;
    const page = await queryLogs(ctx.userId, {
      from: params.get("from"),
      to: params.get("to"),
      status: params.get("status"),
      q: null,
      page: Number(params.get("page") ?? "1") || 1,
      pageSize,
    });
    return NextResponse.json(page);
  } catch (error) {
    return errorResponse(error);
  }
}
