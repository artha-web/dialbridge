import { NextResponse, type NextRequest } from "next/server";
import { stat } from "node:fs/promises";
import path from "node:path";
import { errorResponse, requireUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

/** Report whether a built APK exists. Never returns a fake download link. */
export async function GET(req: NextRequest): Promise<NextResponse> {
  try {
    requireUser(req);
    const apkPath = path.join(process.cwd(), "public", "downloads", "dialbridge-agent.apk");
    const info = await stat(apkPath).catch(() => null);
    if (!info || !info.isFile() || info.size === 0) {
      return NextResponse.json({ available: false, fileName: "dialbridge-agent.apk" });
    }
    return NextResponse.json({
      available: true,
      fileName: "dialbridge-agent.apk",
      sizeBytes: info.size,
      builtAt: info.mtime.toISOString(),
      downloadUrl: "/api/apk/download",
    });
  } catch (error) {
    return errorResponse(error);
  }
}
