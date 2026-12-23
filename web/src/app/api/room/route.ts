import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { ApiError, errorResponse, requireUser } from "@/lib/auth";
import { randomPairingCode, randomRoomId } from "@/lib/crypto";
import { LIMITS } from "@/lib/constants";
import { getRuntime } from "@/lib/realtime";

export const dynamic = "force-dynamic";

/** Get the user's room and a fresh pairing code (valid 5 minutes). */
export async function GET(req: NextRequest): Promise<NextResponse> {
  try {
    const session = requireUser(req);
    let room = await prisma.room.findUnique({ where: { userId: session.userId } });
    if (!room) {
      room = await prisma.room.create({
        data: {
          userId: session.userId,
          roomId: randomRoomId(),
          pairingCode: randomPairingCode(),
          pairingExpiresAt: new Date(Date.now() + LIMITS.PAIRING_TTL_MS),
        },
      });
    }
    if (room.pairingExpiresAt.getTime() <= Date.now()) {
      room = await prisma.room.update({
        where: { id: room.id },
        data: {
          pairingCode: randomPairingCode(),
          pairingExpiresAt: new Date(Date.now() + LIMITS.PAIRING_TTL_MS),
        },
      });
    }
    getRuntime().roomByUser.set(session.userId, room.roomId);
    const deviceCount = await prisma.device.count({ where: { userId: session.userId } });
    return NextResponse.json({
      roomId: room.roomId,
      pairingCode: room.pairingCode,
      pairingExpiresAt: room.pairingExpiresAt.toISOString(),
      deviceCount,
    });
  } catch (error) {
    return errorResponse(error);
  }
}

/** Rotate the pairing code. The old code stops working immediately. */
export async function POST(req: NextRequest): Promise<NextResponse> {
  try {
    const session = requireUser(req);
    const room = await prisma.room.findUnique({ where: { userId: session.userId } });
    if (!room) throw new ApiError(404, "Room not found");
    const updated = await prisma.room.update({
      where: { id: room.id },
      data: {
        pairingCode: randomPairingCode(),
        pairingExpiresAt: new Date(Date.now() + LIMITS.PAIRING_TTL_MS),
      },
    });
    return NextResponse.json({
      roomId: updated.roomId,
      pairingCode: updated.pairingCode,
      pairingExpiresAt: updated.pairingExpiresAt.toISOString(),
    });
  } catch (error) {
    return errorResponse(error);
  }
}
