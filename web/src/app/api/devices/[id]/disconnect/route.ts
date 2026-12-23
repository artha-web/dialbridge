import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { ApiError, errorResponse, requireUser } from "@/lib/auth";
import { emitDeviceUpdate, handleAgentDisconnect } from "@/lib/queue-engine";
import { getIO, getRuntime } from "@/lib/realtime";

/** Disconnect a paired device's socket without deleting it. */
export async function POST(
  req: NextRequest,
  context: { params: { id: string } },
): Promise<NextResponse> {
  try {
    const session = requireUser(req);
    const device = await prisma.device.findFirst({
      where: { id: context.params.id, userId: session.userId },
    });
    if (!device) throw new ApiError(404, "Device not found");

    const runtime = getRuntime();
    const io = getIO();
    const agent = runtime.onlineAgents.get(session.userId);
    if (agent && agent.deviceId === device.id) {
      const socket = io?.of("/agent").sockets.get(agent.socketId);
      if (socket) {
        socket.disconnect(true);
      } else {
        await handleAgentDisconnect(session.userId, agent.socketId);
      }
    }
    await prisma.device
      .update({ where: { id: device.id }, data: { isOnline: false, socketId: null } })
      .catch(() => undefined);
    await emitDeviceUpdate(session.userId);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
