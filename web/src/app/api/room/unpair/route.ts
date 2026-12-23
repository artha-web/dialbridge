import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { errorResponse, requireUser } from "@/lib/auth";
import { emitDeviceUpdate } from "@/lib/queue-engine";
import { getIO, getRuntime, hasOnlineAgent } from "@/lib/realtime";

/** Unpair all Android devices for the signed-in user. */
export async function POST(req: NextRequest): Promise<NextResponse> {
  try {
    const session = requireUser(req);
    const userId = session.userId;
    const devices = await prisma.device.findMany({ where: { userId } });
    const io = getIO();
    const agent = getRuntime().onlineAgents.get(userId);
    if (io && agent) {
      io.of("/agent").sockets.get(agent.socketId)?.disconnect(true);
    }
    getRuntime().onlineAgents.delete(userId);
    await prisma.device.deleteMany({ where: { userId } });
    await emitDeviceUpdate(userId);
    return NextResponse.json({ ok: true, removed: devices.length });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function GET(req: NextRequest): Promise<NextResponse> {
  try {
    const session = requireUser(req);
    return NextResponse.json({ online: hasOnlineAgent(session.userId) });
  } catch (error) {
    return errorResponse(error);
  }
}
