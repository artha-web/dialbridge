import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { ApiError, errorResponse, requireUser } from "@/lib/auth";
import { randomPairingCode, randomRoomId } from "@/lib/crypto";
import { LIMITS } from "@/lib/constants";
import { getRuntime } from "@/lib/realtime";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest): Promise<NextResponse> {
  try {
    const session = requireUser(req);
    const user = await prisma.user.findUnique({
      where: { id: session.userId },
      select: { id: true, name: true, email: true, createdAt: true },
    });
    if (!user) {
      throw new ApiError(401, "Unauthorized");
    }

    // Make sure every user always has a room (self-heal older rows).
    let room = await prisma.room.findUnique({ where: { userId: user.id } });
    if (!room) {
      room = await prisma.room.create({
        data: {
          userId: user.id,
          roomId: randomRoomId(),
          pairingCode: randomPairingCode(),
          pairingExpiresAt: new Date(Date.now() + LIMITS.PAIRING_TTL_MS),
        },
      });
    }
    getRuntime().roomByUser.set(user.id, room.roomId);

    // Tokens are sent in the httpOnly cookie only; the client never reads the JWT.
    return NextResponse.json({
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        createdAt: user.createdAt.toISOString(),
      },
      room: { roomId: room.roomId },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
