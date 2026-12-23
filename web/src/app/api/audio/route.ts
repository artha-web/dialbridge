import { NextResponse, type NextRequest } from "next/server";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { prisma } from "@/lib/prisma";
import { ApiError, errorResponse, requireUser } from "@/lib/auth";
import { LIMITS } from "@/lib/constants";
import { randomId } from "@/lib/crypto";
import { createSignedAudioUrl, serverOrigin } from "@/lib/audio";

export const dynamic = "force-dynamic";

const ALLOWED_EXT = [".mp3", ".wav"];

function uploadsDir(): string {
  return path.join(process.cwd(), "public", "uploads");
}

/** List uploaded audio files. Signed URLs are valid for 1 hour. */
export async function GET(req: NextRequest): Promise<NextResponse> {
  try {
    const session = requireUser(req);
    const files = await prisma.audioFile.findMany({
      where: { userId: session.userId },
      orderBy: { createdAt: "desc" },
    });
    const origin = serverOrigin(req.nextUrl.origin);
    return NextResponse.json({
      files: files.map((file) => ({
        id: file.id,
        fileName: file.fileName,
        sizeBytes: file.sizeBytes,
        durationSec: file.durationSec,
        url: createSignedAudioUrl(file.id, session.userId, origin),
        expiresInSec: LIMITS.AUDIO_URL_TTL_SEC,
        createdAt: file.createdAt.toISOString(),
      })),
    });
  } catch (error) {
    return errorResponse(error);
  }
}

/** Upload an MP3 or WAV file (max 10 MB). Stored in public/uploads, served only via signed URL. */
export async function POST(req: NextRequest): Promise<NextResponse> {
  try {
    const session = requireUser(req);
    const form = await req.formData().catch(() => null);
    if (!form) throw new ApiError(400, "Expected multipart form data with a 'file' field");
    const file = form.get("file");
    if (!(file instanceof File)) throw new ApiError(400, "No file uploaded");

    const originalName = path.basename(file.name || "audio").slice(0, 120);
    const ext = path.extname(originalName).toLowerCase();
    if (!ALLOWED_EXT.includes(ext)) {
      throw new ApiError(415, "Only MP3 and WAV audio files are allowed");
    }
    const allowedMime = ["audio/mpeg", "audio/mp3", "audio/wav", "audio/x-wav", "audio/wave", "audio/vnd.wave"];
    if (file.type && !allowedMime.includes(file.type.toLowerCase())) {
      throw new ApiError(415, "Only MP3 and WAV audio files are allowed");
    }
    if (file.size <= 0) throw new ApiError(400, "File is empty");
    if (file.size > LIMITS.AUDIO_MAX_BYTES) {
      throw new ApiError(413, "Audio file is too large. Maximum size is 10 MB.");
    }

    const storedName = `${randomId(12)}${ext}`;
    const dir = uploadsDir();
    await mkdir(dir, { recursive: true });
    const bytes = Buffer.from(await file.arrayBuffer());
    await writeFile(path.join(dir, storedName), bytes);

    const record = await prisma.audioFile.create({
      data: {
        userId: session.userId,
        fileName: originalName,
        fileUrl: `/uploads/${storedName}`,
        durationSec: 0,
        sizeBytes: bytes.length,
      },
    });

    return NextResponse.json(
      {
        file: {
          id: record.id,
          fileName: record.fileName,
          sizeBytes: record.sizeBytes,
          durationSec: record.durationSec,
          url: createSignedAudioUrl(record.id, session.userId, serverOrigin(req.nextUrl.origin)),
          expiresInSec: LIMITS.AUDIO_URL_TTL_SEC,
          createdAt: record.createdAt.toISOString(),
        },
      },
      { status: 201 },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
