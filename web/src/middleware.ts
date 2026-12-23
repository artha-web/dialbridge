import { NextResponse, type NextRequest } from "next/server";

/**
 * Audio uploads live under public/uploads for the MVP, but they must only be
 * reachable through the signed stream endpoint (/api/audio/stream/:id?token=).
 * Block direct access to /uploads/* here.
 */
export function middleware(request: NextRequest): NextResponse {
  if (request.nextUrl.pathname.startsWith("/uploads/")) {
    return new NextResponse("Forbidden: use a signed audio URL", { status: 403 });
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/uploads/:path*"],
};
