import { prisma } from "./prisma";
import { LIMITS } from "./constants";

export const OPT_OUT_KEYWORDS = ["STOP", "UNSUBSCRIBE", "CANCEL", "END", "QUIT", "OPT OUT", "OPT-OUT"];

export interface ContactFlags {
  consent: boolean;
  isOptedOut: boolean;
  isDND: boolean;
}

/** Hard compliance gate. Returns a rejection reason or null when the contact may be called. */
export function contactRejectionReason(contact: ContactFlags | null): string | null {
  if (!contact) return "No Consent (contact not found in your contact list)";
  if (contact.isOptedOut) return "Opted Out";
  if (contact.isDND) return "DND";
  if (!contact.consent) return "No Consent";
  return null;
}

/** Start of the current UTC day. Used for the 200 calls/day limit. */
export function startOfToday(now: Date = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

export async function countCallsToday(userId: string): Promise<number> {
  return prisma.callLog.count({
    where: { userId, direction: "OUT", startedAt: { gte: startOfToday() } },
  });
}

export async function remainingDailyCalls(userId: string): Promise<number> {
  const used = await countCallsToday(userId);
  return Math.max(0, LIMITS.DAILY_CALL_LIMIT - used);
}

export async function logConsent(userId: string, phone: string, action: string, source: string): Promise<void> {
  await prisma.consentLog.create({ data: { userId, phone, action, source } });
}

export function isOptOutMessage(body: string): boolean {
  const normalized = body.trim().toUpperCase().replace(/[.!?]+$/g, "");
  return OPT_OUT_KEYWORDS.includes(normalized);
}

/** Find a contact for a user and return its compliance status. */
export async function checkContactCallable(
  userId: string,
  phone: string,
): Promise<{ contactId: string | null; reason: string | null }> {
  const contact = await prisma.contact.findUnique({
    where: { userId_phone: { userId, phone } },
    select: { id: true, consent: true, isOptedOut: true, isDND: true },
  });
  const reason = contactRejectionReason(contact);
  return { contactId: contact?.id ?? null, reason };
}
