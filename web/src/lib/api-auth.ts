import { NextResponse, type NextRequest } from "next/server";
import type { ApiKey } from "@prisma/client";
import { ApiError } from "./auth";
import { prisma } from "./prisma";
import { randomId, safeEqualHex, sha256Hex } from "./crypto";
import { LIMITS } from "./constants";
import { checkRateLimit, clientIp } from "./rate-limit";

const KEY_PREFIX = "dbk_";

/** Create a new API key. Returns the full key ONCE; only the SHA-256 hash is stored. */
export async function createApiKey(userId: string): Promise<{ apiKey: ApiKey; fullKey: string }> {
  const prefix = `${KEY_PREFIX}${randomId(4)}`;
  const secretPart = randomId(24);
  const fullKey = `${prefix}_${secretPart}`;
  const apiKey = await prisma.apiKey.create({
    data: {
      userId,
      prefix,
      keyHash: sha256Hex(fullKey),
      isActive: true,
    },
  });
  return { apiKey, fullKey };
}

export function extractApiKey(req: NextRequest): string | null {
  const header = req.headers.get("authorization");
  if (header && header.toLowerCase().startsWith("bearer ")) {
    const value = header.slice(7).trim();
    if (value) return value;
  }
  const xKey = req.headers.get("x-api-key");
  if (xKey && xKey.trim()) return xKey.trim();
  return null;
}

export interface ApiKeyContext {
  userId: string;
  apiKeyId: string;
  prefix: string;
}

/** Verify an API key (Bearer or X-API-KEY) and apply the 60 req/min limit. */
export async function requireApiKey(req: NextRequest): Promise<ApiKeyContext> {
  const fullKey = extractApiKey(req);
  if (!fullKey) throw new ApiError(401, "Missing API key. Use Authorization: Bearer <key> or X-API-KEY.");
  const prefix = fullKey.split("_").slice(0, 2).join("_");
  if (!prefix.startsWith(KEY_PREFIX) || fullKey.split("_").length !== 3) {
    throw new ApiError(401, "Invalid API key");
  }

  const hash = sha256Hex(fullKey);
  const candidates = await prisma.apiKey.findMany({
    where: { prefix, isActive: true },
  });
  const match = candidates.find((candidate) => safeEqualHex(candidate.keyHash, hash));
  if (!match) throw new ApiError(401, "Invalid or revoked API key");

  const limit = checkRateLimit(`apikey:${match.id}`, LIMITS.API_RATE_LIMIT_PER_MIN);
  if (!limit.ok) {
    const response = new ApiError(429, `Rate limit exceeded: 60 requests per minute. Retry in ${limit.retryAfterSec}s.`);
    throw response;
  }

  // Fire and forget; never block the request on the timestamp update.
  void prisma.apiKey
    .update({ where: { id: match.id }, data: { lastUsedAt: new Date() } })
    .catch(() => undefined);

  return { userId: match.userId, apiKeyId: match.id, prefix: match.prefix };
}

/** Attach rate-limit headers to a v1 response. */
export function withApiHeaders(response: NextResponse, limit: number, remaining: number): NextResponse {
  response.headers.set("X-RateLimit-Limit", String(limit));
  response.headers.set("X-RateLimit-Remaining", String(Math.max(0, remaining)));
  return response;
}

export function rateLimitByIp(req: NextRequest, bucket: string, limit: number, windowMs: number): void {
  const result = checkRateLimit(`${bucket}:${clientIp(req)}`, limit, windowMs);
  if (!result.ok) {
    throw new ApiError(429, `Too many requests. Retry in ${result.retryAfterSec}s.`);
  }
}

export function corsPreflight(): NextResponse {
  return new NextResponse(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization, X-API-KEY, X-DialBridge-Signature",
    },
  });
}
