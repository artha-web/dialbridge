import bcrypt from "bcryptjs";
import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { ApiError, errorResponse, requireUser } from "@/lib/auth";
import { changePasswordSchema, zodMessage } from "@/lib/validation";
import { rateLimitByIp } from "@/lib/api-auth";

/** Change the account password after checking the current one. */
export async function POST(req: NextRequest): Promise<NextResponse> {
  try {
    const session = requireUser(req);
    rateLimitByIp(req, "change-password", 10, 10 * 60_000);
    const body: unknown = await req.json().catch(() => null);
    const parsed = changePasswordSchema.safeParse(body);
    if (!parsed.success) throw new ApiError(400, zodMessage(parsed.error));

    const user = await prisma.user.findUnique({ where: { id: session.userId } });
    if (!user) throw new ApiError(401, "Unauthorized");
    const ok = await bcrypt.compare(parsed.data.currentPassword, user.passwordHash);
    if (!ok) throw new ApiError(400, "Current password is incorrect");

    const passwordHash = await bcrypt.hash(parsed.data.newPassword, 12);
    await prisma.user.update({ where: { id: user.id }, data: { passwordHash } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
