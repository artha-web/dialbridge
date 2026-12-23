import { NextResponse, type NextRequest } from "next/server";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { prisma } from "@/lib/prisma";
import { verifySignedAudioToken } from "@/lib/audio";

export const dynamic = "force-dynamic";

const MIME: Record<string, string> = {
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
};

/**
 * Serve an audio file ONLY with a valid, unexpired signed token (1 hour).
 * Supports HTTP Range so Android MediaPlayer can stream the file.
 */
export async function GET(
  req: NextRequest,
  context: { params: { id: string } },
): Promise<NextResponse> {
  try {
    const token = req.nextUrl.searchParams.get("token") ?? "";
    const payload = verifySignedAudioToken(context.params.id, token);
    if (!payload) {
      return NextResponse.json({ error: "Invalid or expired signed URL" }, { status: 403 });
    }

    const file = await prisma.audioFile.findUnique({ where: { id: payload.audioId } });
    if (!file || file.userId !== payload.userId) {
      return NextResponse.json({ error: "Audio file not found" }, { status: 404 });
    }

    const storedName = path.basename(file.fileUrl);
    const fullPath = path.join(process.cwd(), "public", "uploads", storedName);
    const info = await stat(fullPath).catch(() => null);
    if (!info) {
      return NextResponse.json({ error: "Audio file missing on disk" }, { status: 404 });
    }
    const ext = path.extname(storedName).toLowerCase();
    const contentType = MIME[ext] ?? "application/octet-stream";
    const data = await readFile(fullPath);

    const range = req.headers.get("range");
    const baseHeaders: Record<string, string> = {
      "Content-Type": contentType,
      "Accept-Ranges": "bytes",
      "Cache-Control": "private, no-store",
      "Content-Disposition": `inline; filename="${file.fileName.replace(/["\\\r\n]/g, "_")}"`,
    };

    if (range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
      if (match) {
        const start = match[1] ? Number(match[1]) : 0;
        const end = match[2] ? Math.min(Number(match[2]), data.length - 1) : data.length - 1;
        if (Number.isFinite(start) && start <= end && start < data.length) {
          const chunk = data.subarray(start, end + 1);
          return new NextResponse(new Uint8Array(chunk), {
            status: 206,
            headers: {
              ...baseHeaders,
              "Content-Range": `bytes ${start}-${end}/${data.length}`,
              "Content-Length": String(chunk.length),
            },
          });
        }
      }
      return new NextResponse(null, {
        status: 416,
        headers: { "Content-Range": `bytes */${data.length}` },
      });
    }

    return new NextResponse(new Uint8Array(data), {
      status: 200,
      headers: { ...baseHeaders, "Content-Length": String(data.length) },
    });
  } catch {
    return NextResponse.json({ error: "Could not read audio file" }, { status: 500 });
  }
}
