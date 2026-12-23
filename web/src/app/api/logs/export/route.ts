import { NextResponse, type NextRequest } from "next/server";
import { errorResponse, requireUser } from "@/lib/auth";
import { buildLogsCsv } from "@/lib/logs-service";

export const dynamic = "force-dynamic";

/** Export the filtered call log as CSV. Numbers are masked after 24 hours. */
export async function GET(req: NextRequest): Promise<NextResponse> {
  try {
    const session = requireUser(req);
    const params = req.nextUrl.searchParams;
    const csv = await buildLogsCsv(session.userId, {
      from: params.get("from"),
      to: params.get("to"),
      status: params.get("status"),
      q: params.get("q"),
    });
    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="dialbridge-call-log-${new Date().toISOString().slice(0, 10)}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
