import { prisma } from "./prisma";
import { checkContactCallable, logConsent } from "./compliance";
import { emitToAgents, emitToUserRoom, hasOnlineAgent } from "./realtime";
import { maskPhone } from "./mask";
import { fireWebhook } from "./webhooks";

export interface SmsView {
  id: string;
  maskedPhone: string;
  direction: string;
  body: string;
  status: string;
  createdAt: string;
}

export async function getSmsViews(userId: string, limit = 100): Promise<SmsView[]> {
  const rows = await prisma.smsMessage.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    take: limit,
  });
  return rows.map((row) => ({
    id: row.id,
    maskedPhone: maskPhone(row.phone),
    direction: row.direction,
    body: row.body,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
  }));
}

/**
 * Send an SMS through the user's paired phone.
 * Enforces consent, opt-out and DND rules in the backend.
 */
export async function sendSmsForUser(
  userId: string,
  to: string,
  message: string,
  source: string,
): Promise<SmsView> {
  const { reason } = await checkContactCallable(userId, to);
  if (reason) {
    throw new Error(`Cannot send SMS: ${reason}`);
  }
  if (!hasOnlineAgent(userId)) {
    throw new Error("Phone is offline. Pair and connect the Android agent first.");
  }

  const row = await prisma.smsMessage.create({
    data: { userId, phone: to, direction: "OUT", body: message, status: "SENDING" },
  });

  const sent = emitToAgents(userId, "SEND_SMS", { smsId: row.id, to, message });
  if (!sent) {
    await prisma.smsMessage.update({ where: { id: row.id }, data: { status: "FAILED" } });
    throw new Error("Phone is offline. Pair and connect the Android agent first.");
  }

  await logConsent(userId, to, "SMS", source);
  void fireWebhook(userId, "sms.sent", { smsId: row.id, phone: maskPhone(to), length: message.length });
  await emitToUserRoom(userId, "sms:update", { at: Date.now() });

  return {
    id: row.id,
    maskedPhone: maskPhone(row.phone),
    direction: row.direction,
    body: row.body,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
  };
}
