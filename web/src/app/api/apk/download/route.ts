import { NextResponse, type NextRequest } from "next/server";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { ApiError, errorResponse, requireUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

/** Download the built Android APK, if it exists on disk. */
export async function GET(req: NextRequest): Promise<NextResponse> {
  try {
    requireUser(req);
    const apkPath = path.join(process.cwd(), "public", "downloads", "dialbridge-agent.apk");
    const data = await readFile(apkPath).catch(() => null);
    if (!data || data.length === 0) {
      throw new ApiError(404, "No APK built yet. Run npm run build:apk first.");
    }
    return new NextResponse(new Uint8Array(data), {
      status: 200,
      headers: {
        "Content-Type": "application/vnd.android.package-archive",
        "Content-Disposition": 'attachment; filename="dialbridge-agent.apk"',
        "Content-Length": String(data.length),
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
