import jwt from "jsonwebtoken";
import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, LIMITS } from "./constants";

function secret(): string {
  const value = process.env.JWT_SECRET;
  if (!value || value.length < 16) {
    throw new Error("JWT_SECRET is missing or too short. Set it in .env (see .env.example).");
  }
  return value;
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function errorResponse(error: unknown): NextResponse {
  if (error instanceof ApiError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  console.error("[api] unexpected error:", error instanceof Error ? error.message : "unknown");
  return NextResponse.json({ error: "Internal server error" }, { status: 500 });
}

// ---------- Session (dashboard) tokens ----------

export interface SessionPayload {
  userId: string;
  role: "user";
}

export interface AgentPayload {
  userId: string;
  roomId: string;
  deviceId: string;
  role: "agent";
}

export function signSessionToken(userId: string): string {
  const payload: SessionPayload = { userId, role: "user" };
  return jwt.sign(payload, secret(), { expiresIn: `${LIMITS.SESSION_TTL_DAYS}d` });
}

export function verifySessionToken(token: string): SessionPayload | null {
  try {
    const decoded = jwt.verify(token, secret());
    if (typeof decoded === "string" || decoded === null) return null;
    if (decoded.role !== "user" || typeof decoded.userId !== "string") return null;
    return { userId: decoded.userId, role: "user" };
  } catch {
    return null;
  }
}

export function signAgentToken(payload: Omit<AgentPayload, "role">): string {
  const full: AgentPayload = { ...payload, role: "agent" };
  return jwt.sign(full, secret(), { expiresIn: `${LIMITS.AGENT_TOKEN_TTL_DAYS}d` });
}

export function verifyAgentToken(token: string): AgentPayload | null {
  try {
    const decoded = jwt.verify(token, secret());
    if (typeof decoded === "string" || decoded === null) return null;
    if (
      decoded.role !== "agent" ||
      typeof decoded.userId !== "string" ||
      typeof decoded.roomId !== "string" ||
      typeof decoded.deviceId !== "string"
    ) {
      return null;
    }
    return {
      role: "agent",
      userId: decoded.userId,
      roomId: decoded.roomId,
      deviceId: decoded.deviceId,
    };
  } catch {
    return null;
  }
}

export function setSessionCookie(response: NextResponse, token: string): void {
  response.cookies.set({
    name: SESSION_COOKIE,
    value: token,
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.COOKIE_SECURE === "true",
    path: "/",
    maxAge: LIMITS.SESSION_TTL_DAYS * 24 * 60 * 60,
  });
}

export function clearSessionCookie(response: NextResponse): void {
  response.cookies.set({
    name: SESSION_COOKIE,
    value: "",
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.COOKIE_SECURE === "true",
    path: "/",
    maxAge: 0,
  });
}

/** Read and verify the session cookie from an API request. Returns null when signed out. */
export function getSession(req: NextRequest): SessionPayload | null {
  const token = req.cookies.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  return verifySessionToken(token);
}

/** Require a valid JWT session or throw 401. */
export function requireUser(req: NextRequest): SessionPayload {
  const session = getSession(req);
  if (!session) throw new ApiError(401, "Unauthorized");
  return session;
}

export function sessionCookieName(): string {
  return SESSION_COOKIE;
}
