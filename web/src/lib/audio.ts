import crypto from "node:crypto";
import { LIMITS } from "./constants";

function secret(): string {
  const value = process.env.JWT_SECRET;
  if (!value) throw new Error("JWT_SECRET is missing");
  return value;
}

function base64url(input: Buffer | string): string {
  return Buffer.from(input).toString("base64url");
}

/** Create a signed, time-limited URL for an audio file (valid 1 hour). */
export function createSignedAudioUrl(audioId: string, userId: string, origin: string): string {
  const exp = Math.floor(Date.now() / 1000) + LIMITS.AUDIO_URL_TTL_SEC;
  const payload = base64url(JSON.stringify({ a: audioId, u: userId, exp }));
  const sig = crypto.createHmac("sha256", secret()).update(payload).digest("base64url");
  const base = origin.replace(/\/+$/, "");
  return `${base}/api/audio/stream/${encodeURIComponent(audioId)}?token=${payload}.${sig}`;
}

export interface SignedAudioPayload {
  audioId: string;
  userId: string;
  exp: number;
}

export function verifySignedAudioToken(audioId: string, token: string): SignedAudioPayload | null {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  if (!payload || !sig) return null;
  const expected = crypto.createHmac("sha256", secret()).update(payload).digest("base64url");
  const given = Buffer.from(sig);
  const want = Buffer.from(expected);
  if (given.length !== want.length || !crypto.timingSafeEqual(given, want)) return null;
  try {
    const parsed: unknown = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (typeof parsed !== "object" || parsed === null) return null;
    const record = parsed as Record<string, unknown>;
    if (
      typeof record.a !== "string" ||
      typeof record.u !== "string" ||
      typeof record.exp !== "number"
    ) {
      return null;
    }
    if (record.a !== audioId) return null;
    if (record.exp * 1000 < Date.now()) return null;
    return { audioId: record.a, userId: record.u, exp: record.exp };
  } catch {
    return null;
  }
}

/** Public origin used when building signed audio URLs for the phone. */
export function serverOrigin(requestOrigin?: string): string {
  const configured = process.env.NEXT_PUBLIC_WS_URL;
  if (configured && configured.trim()) return configured.replace(/\/+$/, "");
  if (requestOrigin) return requestOrigin.replace(/\/+$/, "");
  return "http://localhost:3000";
}
