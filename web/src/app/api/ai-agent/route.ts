import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { ApiError, errorResponse, requireUser } from "@/lib/auth";
import { aiAgentSchema, zodMessage } from "@/lib/validation";

export const dynamic = "force-dynamic";

/** AI Agent settings are saved only; nothing auto-calls. */
export async function GET(req: NextRequest): Promise<NextResponse> {
  try {
    const session = requireUser(req);
    const config = await prisma.aiAgentConfig.findUnique({ where: { userId: session.userId } });
    return NextResponse.json({
      config: config
        ? {
            name: config.name,
            greeting: config.greeting,
            voice: config.voice,
            enabled: config.enabled,
            updatedAt: config.updatedAt.toISOString(),
          }
        : { name: "", greeting: "", voice: "en-IN-Female", enabled: false, updatedAt: null },
    });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PUT(req: NextRequest): Promise<NextResponse> {
  try {
    const session = requireUser(req);
    const body: unknown = await req.json().catch(() => null);
    const parsed = aiAgentSchema.safeParse(body);
    if (!parsed.success) throw new ApiError(400, zodMessage(parsed.error));
    const config = await prisma.aiAgentConfig.upsert({
      where: { userId: session.userId },
      create: { userId: session.userId, ...parsed.data },
      update: parsed.data,
    });
    return NextResponse.json({
      config: {
        name: config.name,
        greeting: config.greeting,
        voice: config.voice,
        enabled: config.enabled,
        updatedAt: config.updatedAt.toISOString(),
      },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
