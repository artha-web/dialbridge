import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { ApiError, errorResponse, requireUser } from "@/lib/auth";
import { profileSchema, zodMessage } from "@/lib/validation";
import { countCallsToday } from "@/lib/compliance";
import { LIMITS } from "@/lib/constants";
import { getDeviceViews } from "@/lib/queue-engine";
import { hasOnlineAgent } from "@/lib/realtime";

export const dynamic = "force-dynamic";

/** Admin overview: profile, devices, daily usage and key summary. */
export async function GET(req: NextRequest): Promise<NextResponse> {
  try {
    const session = requireUser(req);
    const [user, devices, callsToday, activeKeys, contactCount] = await Promise.all([
      prisma.user.findUnique({
        where: { id: session.userId },
        select: { id: true, name: true, email: true, createdAt: true },
      }),
      getDeviceViews(session.userId),
      countCallsToday(session.userId),
      prisma.apiKey.count({ where: { userId: session.userId, isActive: true } }),
      prisma.contact.count({ where: { userId: session.userId } }),
    ]);
    if (!user) throw new ApiError(401, "Unauthorized");
    return NextResponse.json({
      user: { id: user.id, name: user.name, email: user.email, createdAt: user.createdAt.toISOString() },
      devices,
      phoneOnline: hasOnlineAgent(session.userId),
      usage: { callsToday, dailyLimit: LIMITS.DAILY_CALL_LIMIT },
      activeKeys,
      contactCount,
    });
  } catch (error) {
    return errorResponse(error);
  }
}

/** Update the user's display name. */
export async function PATCH(req: NextRequest): Promise<NextResponse> {
  try {
    const session = requireUser(req);
    const body: unknown = await req.json().catch(() => null);
    const parsed = profileSchema.safeParse(body);
    if (!parsed.success) throw new ApiError(400, zodMessage(parsed.error));
    const user = await prisma.user.update({
      where: { id: session.userId },
      data: { name: parsed.data.name },
      select: { id: true, name: true, email: true },
    });
    return NextResponse.json({ user });
  } catch (error) {
    return errorResponse(error);
  }
}
