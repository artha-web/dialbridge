import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { errorResponse, requireUser } from "@/lib/auth";
import { emitDeviceUpdate, handleAgentDisconnect } from "@/lib/queue-engine";
import { getIO, getRuntime } from "@/lib/realtime";

/** Danger zone: unpair every Android device of the signed-in user. */
export async function POST(req: NextRequest): Promise<NextResponse> {
  try {
    const session = requireUser(req);
    const userId = session.userId;
    const runtime = getRuntime();
    const io = getIO();
    const agent = runtime.onlineAgents.get(userId);
    if (agent) {
      const socket = io?.of("/agent").sockets.get(agent.socketId);
      if (socket) socket.disconnect(true);
      else await handleAgentDisconnect(userId, agent.socketId);
    }
    runtime.onlineAgents.delete(userId);
    const result = await prisma.device.deleteMany({ where: { userId } });
    await emitDeviceUpdate(userId);
    return NextResponse.json({ ok: true, removed: result.count });
  } catch (error) {
    return errorResponse(error);
  }
}
