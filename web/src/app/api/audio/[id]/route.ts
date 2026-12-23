import { NextResponse, type NextRequest } from "next/server";
import { unlink } from "node:fs/promises";
import path from "node:path";
import { prisma } from "@/lib/prisma";
import { ApiError, errorResponse, requireUser } from "@/lib/auth";
import { LIMITS } from "@/lib/constants";
import { createSignedAudioUrl, serverOrigin } from "@/lib/audio";

export const dynamic = "force-dynamic";

/** Get a fresh signed URL (valid 1 hour) for one of the user's audio files. */
export async function GET(
  req: NextRequest,
  context: { params: { id: string } },
): Promise<NextResponse> {
  try {
    const session = requireUser(req);
    const file = await prisma.audioFile.findFirst({
      where: { id: context.params.id, userId: session.userId },
    });
    if (!file) throw new ApiError(404, "Audio file not found");
    return NextResponse.json({
      id: file.id,
      fileName: file.fileName,
      url: createSignedAudioUrl(file.id, session.userId, serverOrigin(req.nextUrl.origin)),
      expiresInSec: LIMITS.AUDIO_URL_TTL_SEC,
    });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: { id: string } },
): Promise<NextResponse> {
  try {
    const session = requireUser(req);
    const file = await prisma.audioFile.findFirst({
      where: { id: context.params.id, userId: session.userId },
    });
    if (!file) throw new ApiError(404, "Audio file not found");
    await prisma.audioFile.delete({ where: { id: file.id } });
    const storedName = path.basename(file.fileUrl);
    await unlink(path.join(process.cwd(), "public", "uploads", storedName)).catch(() => undefined);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
