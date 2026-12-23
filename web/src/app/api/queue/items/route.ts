import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { ApiError, errorResponse, requireUser } from "@/lib/auth";
import { E164_REGEX, queueAddSchema, zodMessage } from "@/lib/validation";
import { contactRejectionReason, logConsent } from "@/lib/compliance";
import { LIMITS } from "@/lib/constants";
import { randomId } from "@/lib/crypto";
import { maskPhone } from "@/lib/mask";
import { emitQueueUpdate } from "@/lib/queue-engine";

interface RejectedNumber {
  maskedPhone: string;
  reason: string;
}

/** Add numbers to the queue. Invalid, duplicate, non-consented, DND and opted-out numbers are rejected. */
export async function POST(req: NextRequest): Promise<NextResponse> {
  try {
    const session = await requireUser(req);
    const body: unknown = await req.json().catch(() => null);
    const parsed = queueAddSchema.safeParse(body);
    if (!parsed.success) throw new ApiError(400, zodMessage(parsed.error));

    // Split "one per line, comma or newline separated" input, then normalize.
    const rawTokens = parsed.data.numbers.flatMap((entry) => entry.split(/[\n,;]+/));
    const rejected: RejectedNumber[] = [];
    const seen = new Set<string>();
    const valid: string[] = [];
    let duplicates = 0;

    for (const raw of rawTokens) {
      const token = raw.trim();
      if (!token) continue;
      const normalized = token.replace(/[\s\-()]/g, "");
      if (!E164_REGEX.test(normalized)) {
        rejected.push({
          maskedPhone: token.slice(0, 24),
          reason: "Invalid format. Use E.164, e.g. +91 98XXX XXXXX",
        });
        continue;
      }
      if (seen.has(normalized)) {
        duplicates += 1;
        continue;
      }
      seen.add(normalized);
      valid.push(normalized);
    }

    const userId = session.userId;
    const pendingCount = await prisma.callQueueItem.count({ where: { userId, status: "PENDING" } });
    const room = LIMITS.MAX_QUEUE_ITEMS - pendingCount;

    const queueId = `q_${randomId(6)}`;
    const contacts = await prisma.contact.findMany({
      where: { userId, phone: { in: valid } },
      select: { phone: true, consent: true, isOptedOut: true, isDND: true },
    });
    const contactByPhone = new Map(contacts.map((c) => [c.phone, c]));

    let added = 0;
    let overLimit = 0;
    for (const phone of valid) {
      const reason = contactRejectionReason(contactByPhone.get(phone) ?? null);
      if (reason) {
        rejected.push({ maskedPhone: maskPhone(phone), reason });
        continue;
      }
      if (added >= room) {
        overLimit += 1;
        continue;
      }
      await prisma.callQueueItem.create({
        data: { userId, queueId, phone, status: "PENDING" },
      });
      await logConsent(userId, phone, "QUEUED", "dashboard_queue");
      added += 1;
    }

    if (overLimit > 0) {
      rejected.push({
        maskedPhone: `${overLimit} more number(s)`,
        reason: `Queue limit reached: maximum ${LIMITS.MAX_QUEUE_ITEMS} pending numbers per queue`,
      });
    }

    // Keep the raw-error path honest: reject when nothing could be added.
    if (added === 0 && rejected.length === 0 && duplicates > 0) {
      throw new ApiError(400, "All numbers were duplicates or empty");
    }

    await emitQueueUpdate(userId);
    return NextResponse.json(
      { added, queueId, duplicates, rejected, pending: pendingCount + added },
      { status: added > 0 ? 201 : 200 },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
