import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { errorResponse, requireUser } from "@/lib/auth";
import { maskPhoneIfOld } from "@/lib/mask";

export const dynamic = "force-dynamic";

/** Recent consent log entries. Phone numbers are masked after 24 hours. */
export async function GET(req: NextRequest): Promise<NextResponse> {
  try {
    const session = requireUser(req);
    const limitParam = Number(req.nextUrl.searchParams.get("limit") ?? "50");
    const limit = Number.isFinite(limitParam) ? Math.min(200, Math.max(1, Math.round(limitParam))) : 50;
    const rows = await prisma.consentLog.findMany({
      where: { userId: session.userId },
      orderBy: { createdAt: "desc" },
      take: limit,
    });
    const now = new Date();
    return NextResponse.json({
      entries: rows.map((row) => ({
        id: row.id,
        phone: maskPhoneIfOld(row.phone, row.createdAt, now),
        action: row.action,
        source: row.source,
        createdAt: row.createdAt.toISOString(),
      })),
    });
  } catch (error) {
    return errorResponse(error);
  }
}
