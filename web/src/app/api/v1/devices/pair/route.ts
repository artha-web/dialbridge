import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { ApiError, errorResponse, signAgentToken } from "@/lib/auth";
import { pairSchema, zodMessage } from "@/lib/validation";
import { LIMITS } from "@/lib/constants";
import { randomPairingCode } from "@/lib/crypto";
import { corsPreflight, rateLimitByIp } from "@/lib/api-auth";
import { emitDeviceUpdate } from "@/lib/queue-engine";

export const dynamic = "force-dynamic";

export function OPTIONS(): NextResponse {
  return corsPreflight();
}

/**
 * Device pairing handshake.
 * Protected by the 6-digit pairing code (5 minute TTL, single use, rotated on
 * every new pair request) plus an IP rate limit. No other data is returned.
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  try {
    rateLimitByIp(req, "pair", 10, 60_000);
    const body: unknown = await req.json().catch(() => null);
    const parsed = pairSchema.safeParse(body);
    if (!parsed.success) throw new ApiError(400, zodMessage(parsed.error));
    const input = parsed.data;

    const room = await prisma.room.findUnique({ where: { roomId: input.roomId } });
    if (!room) {
      console.warn("[pair] failed attempt: unknown room");
      throw new ApiError(401, "Invalid room ID or pairing code");
    }
    if (room.pairingExpiresAt.getTime() <= Date.now()) {
      console.warn("[pair] failed attempt: pairing code expired");
      throw new ApiError(401, "Pairing code expired. Generate a new code in the dashboard.");
    }
    if (room.pairingCode !== input.pairingCode) {
      console.warn("[pair] failed attempt: wrong pairing code");
      throw new ApiError(401, "Invalid room ID or pairing code");
    }

    const deviceName = input.deviceName || "Android Phone";
    const model = input.model || "Android Phone";
    const androidVersion = input.androidVersion || "Unknown";

    let device = input.deviceId
      ? await prisma.device.findFirst({ where: { id: input.deviceId, userId: room.userId } })
      : null;
    if (device) {
      device = await prisma.device.update({
        where: { id: device.id },
        data: { deviceName, model, androidVersion, roomId: room.roomId },
      });
    } else {
      device = await prisma.device.create({
        data: {
          userId: room.userId,
          roomId: room.roomId,
          deviceName,
          model,
          androidVersion,
        },
      });
    }

    // Single use: rotate the code immediately and start a new 5 minute window.
    await prisma.room.update({
      where: { id: room.id },
      data: {
        pairingCode: randomPairingCode(),
        pairingExpiresAt: new Date(Date.now() + LIMITS.PAIRING_TTL_MS),
      },
    });

    const token = signAgentToken({ userId: room.userId, roomId: room.roomId, deviceId: device.id });
    await emitDeviceUpdate(room.userId);

    console.log(`[pair] device ${device.id} paired to room ${room.roomId}`);
    return NextResponse.json(
      { paired: true, deviceId: device.id, roomId: room.roomId, token },
      { status: 201 },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
