import { prisma } from "./prisma";
import { hmacSha256Hex } from "./crypto";

export type WebhookEvent =
  | "call.started"
  | "call.ended"
  | "call.incoming"
  | "queue.completed"
  | "queue.paused"
  | "sms.sent"
  | "sms.received"
  | "sms.optout"
  | "webhook.test";

export interface WebhookDelivery {
  event: WebhookEvent;
  url: string;
  ok: boolean;
  statusCode: number | null;
  attempts: number;
  at: string;
  error: string | null;
}

const globalForWebhooks = globalThis as unknown as {
  __dialbridgeWebhookDeliveries?: Map<string, WebhookDelivery>;
};
const deliveries: Map<string, WebhookDelivery> = globalForWebhooks.__dialbridgeWebhookDeliveries ?? new Map();
globalForWebhooks.__dialbridgeWebhookDeliveries = deliveries;

export function getLastDelivery(userId: string): WebhookDelivery | null {
  return deliveries.get(userId) ?? null;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function signWebhookPayload(secret: string, body: string): string {
  return `sha256=${hmacSha256Hex(secret, body)}`;
}

async function deliverWithRetry(
  url: string,
  secret: string,
  event: WebhookEvent,
  body: string,
  attemptsAllowed: number,
): Promise<WebhookDelivery> {
  const signature = signWebhookPayload(secret, body);
  let lastError: string | null = null;
  let lastStatus: number | null = null;
  const backoffMs = [1000, 2000, 4000];

  for (let attempt = 1; attempt <= attemptsAllowed; attempt++) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-DialBridge-Signature": signature,
          "X-DialBridge-Event": event,
          "User-Agent": "DialBridge-Webhook/1.0",
        },
        body,
        signal: controller.signal,
      });
      clearTimeout(timer);
      lastStatus = res.status;
      if (res.ok) {
        return {
          event,
          url,
          ok: true,
          statusCode: res.status,
          attempts: attempt,
          at: new Date().toISOString(),
          error: null,
        };
      }
      lastError = `HTTP ${res.status}`;
    } catch (error) {
      lastError = error instanceof Error ? error.message : "network error";
    }
    if (attempt < attemptsAllowed) {
      await sleep(backoffMs[attempt - 1] ?? 4000);
    }
  }

  return {
    event,
    url,
    ok: false,
    statusCode: lastStatus,
    attempts: attemptsAllowed,
    at: new Date().toISOString(),
    error: lastError,
  };
}

/**
 * Send an event to the user's active webhook with HMAC-SHA256 signature.
 * Retries 3 times with backoff. Never throws.
 */
export async function fireWebhook(userId: string, event: WebhookEvent, data: Record<string, unknown>): Promise<WebhookDelivery | null> {
  try {
    const webhook = await prisma.webhook.findFirst({ where: { userId, isActive: true } });
    if (!webhook) return null;
    const body = JSON.stringify({ event, timestamp: new Date().toISOString(), data });
    const delivery = await deliverWithRetry(webhook.url, webhook.secret, event, body, 4);
    deliveries.set(userId, delivery);
    return delivery;
  } catch (error) {
    console.error("[webhook] failed:", error instanceof Error ? error.message : "unknown");
    return null;
  }
}

/** Send a test event and return the delivery result. */
export async function sendTestWebhook(userId: string): Promise<WebhookDelivery> {
  const webhook = await prisma.webhook.findFirst({ where: { userId, isActive: true } });
  if (!webhook) throw new Error("No webhook configured");
  const body = JSON.stringify({
    event: "webhook.test",
    timestamp: new Date().toISOString(),
    data: { message: "DialBridge webhook test" },
  });
  const delivery = await deliverWithRetry(webhook.url, webhook.secret, "webhook.test", body, 1);
  deliveries.set(userId, delivery);
  return delivery;
}
