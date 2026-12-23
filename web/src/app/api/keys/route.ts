import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { errorResponse, requireUser } from "@/lib/auth";
import { createApiKey } from "@/lib/api-auth";
import { LIMITS } from "@/lib/constants";

export const dynamic = "force-dynamic";

function keyView(key: { id: string; prefix: string; lastUsedAt: Date | null; isActive: boolean; createdAt: Date }) {
  return {
    id: key.id,
    prefix: key.prefix,
    lastUsedAt: key.lastUsedAt ? key.lastUsedAt.toISOString() : null,
    isActive: key.isActive,
    createdAt: key.createdAt.toISOString(),
  };
}

export async function GET(req: NextRequest): Promise<NextResponse> {
  try {
    const session = requireUser(req);
    const keys = await prisma.apiKey.findMany({
      where: { userId: session.userId, isActive: true },
      orderBy: { createdAt: "desc" },
    });
    return NextResponse.json({ keys: keys.map(keyView), rateLimitPerMin: LIMITS.API_RATE_LIMIT_PER_MIN });
  } catch (error) {
    return errorResponse(error);
  }
}

/** Create a new API key. The full key is returned ONCE; only a SHA-256 hash is stored. */
export async function POST(req: NextRequest): Promise<NextResponse> {
  try {
    const session = requireUser(req);
    const activeCount = await prisma.apiKey.count({ where: { userId: session.userId, isActive: true } });
    if (activeCount >= 10) {
      return NextResponse.json({ error: "Maximum of 10 active API keys. Revoke one first." }, { status: 409 });
    }
    const { apiKey, fullKey } = await createApiKey(session.userId);
    return NextResponse.json(
      { key: fullKey, apiKey: keyView(apiKey), showOnce: true },
      { status: 201 },
    );
  } catch (error) {
    return errorResponse(error);
  }
}

/** Revoke ALL API keys for the user (danger zone). */
export async function DELETE(req: NextRequest): Promise<NextResponse> {
  try {
    const session = requireUser(req);
    const result = await prisma.apiKey.updateMany({
      where: { userId: session.userId, isActive: true },
      data: { isActive: false },
    });
    return NextResponse.json({ ok: true, revoked: result.count });
  } catch (error) {
    return errorResponse(error);
  }
}
