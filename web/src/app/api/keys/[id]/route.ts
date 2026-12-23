import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { ApiError, errorResponse, requireUser } from "@/lib/auth";

/** Revoke one API key. */
export async function DELETE(
  req: NextRequest,
  context: { params: { id: string } },
): Promise<NextResponse> {
  try {
    const session = requireUser(req);
    const key = await prisma.apiKey.findFirst({
      where: { id: context.params.id, userId: session.userId },
    });
    if (!key) throw new ApiError(404, "API key not found");
    await prisma.apiKey.update({ where: { id: key.id }, data: { isActive: false } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
