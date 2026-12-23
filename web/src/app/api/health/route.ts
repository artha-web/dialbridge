import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/** Public health check. Does not expose any user data. */
export async function GET(): Promise<NextResponse> {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return NextResponse.json({ ok: true, service: "dialbridge", time: new Date().toISOString() });
  } catch {
    return NextResponse.json({ ok: false, service: "dialbridge" }, { status: 503 });
  }
}
