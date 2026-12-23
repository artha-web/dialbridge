import bcrypt from "bcryptjs";
import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { loginSchema, zodMessage } from "@/lib/validation";
import { ApiError, errorResponse, setSessionCookie, signSessionToken } from "@/lib/auth";
import { rateLimitByIp } from "@/lib/api-auth";

export async function POST(req: NextRequest): Promise<NextResponse> {
  try {
    rateLimitByIp(req, "login", 20, 5 * 60_000);
    const body: unknown = await req.json().catch(() => null);
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) throw new ApiError(400, zodMessage(parsed.error));
    const { email, password } = parsed.data;

    const user = await prisma.user.findUnique({ where: { email } });
    const ok = user ? await bcrypt.compare(password, user.passwordHash) : false;
    if (!user || !ok) throw new ApiError(401, "Invalid email or password");

    const response = NextResponse.json({ user: { id: user.id, name: user.name, email: user.email } });
    setSessionCookie(response, signSessionToken(user.id));
    return response;
  } catch (error) {
    return errorResponse(error);
  }
}
