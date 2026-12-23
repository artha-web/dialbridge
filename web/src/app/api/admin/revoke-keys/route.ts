import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { errorResponse, requireUser } from "@/lib/auth";

/** Danger zone: revoke every API key of the signed-in user. */
export async function POST(req: NextRequest): Promise<NextResponse> {
  try {
    const session = requireUser(req);
    const result = await prisma.apiKey.updateMany({
      where: { userId: session.userId, isActive: true },
      data: { isActive: false },
    });
    return NextResponse.json({ ok: true, revoked: result.count });
  } catch (error) {
    return errorResponse(error);
  }
}
