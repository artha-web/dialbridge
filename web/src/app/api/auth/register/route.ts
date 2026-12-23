import bcrypt from "bcryptjs";
import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { registerSchema, zodMessage } from "@/lib/validation";
import { ApiError, errorResponse, setSessionCookie, signSessionToken } from "@/lib/auth";
import { randomPairingCode, randomRoomId } from "@/lib/crypto";
import { LIMITS } from "@/lib/constants";
import { getRuntime } from "@/lib/realtime";
import { rateLimitByIp } from "@/lib/api-auth";

export async function POST(req: NextRequest): Promise<NextResponse> {
  try {
    rateLimitByIp(req, "register", 10, 10 * 60_000);
    const body: unknown = await req.json().catch(() => null);
    const parsed = registerSchema.safeParse(body);
    if (!parsed.success) throw new ApiError(400, zodMessage(parsed.error));
    const { name, email, password } = parsed.data;

    const existing = await prisma.user.findUnique({ where: { email }, select: { id: true } });
    if (existing) throw new ApiError(409, "An account with this email already exists");

    const passwordHash = await bcrypt.hash(password, 12);
    const user = await prisma.user.create({ data: { name, email, passwordHash } });

    const roomId = randomRoomId();
    const room = await prisma.room.create({
      data: {
        userId: user.id,
        roomId,
        pairingCode: randomPairingCode(),
        pairingExpiresAt: new Date(Date.now() + LIMITS.PAIRING_TTL_MS),
      },
    });
    getRuntime().roomByUser.set(user.id, room.roomId);

    const response = NextResponse.json(
      { user: { id: user.id, name: user.name, email: user.email } },
      { status: 201 },
    );
    setSessionCookie(response, signSessionToken(user.id));
    return response;
  } catch (error) {
    return errorResponse(error);
  }
}
