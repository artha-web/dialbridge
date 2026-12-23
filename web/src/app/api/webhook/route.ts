import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { ApiError, errorResponse, requireUser } from "@/lib/auth";
import { webhookSchema, zodMessage } from "@/lib/validation";
import { randomId } from "@/lib/crypto";
import { getLastDelivery, sendTestWebhook } from "@/lib/webhooks";

export const dynamic = "force-dynamic";

function webhookView(webhook: { id: string; url: string; secret: string; isActive: boolean; createdAt: Date }) {
  return {
    id: webhook.id,
    url: webhook.url,
    secret: webhook.secret,
    isActive: webhook.isActive,
    createdAt: webhook.createdAt.toISOString(),
  };
}

export async function GET(req: NextRequest): Promise<NextResponse> {
  try {
    const session = requireUser(req);
    const webhook = await prisma.webhook.findFirst({ where: { userId: session.userId } });
    return NextResponse.json({
      webhook: webhook ? webhookView(webhook) : null,
      lastDelivery: getLastDelivery(session.userId),
    });
  } catch (error) {
    return errorResponse(error);
  }
}

/** Save (or replace) the webhook URL. The signing secret stays the same once created. */
export async function PUT(req: NextRequest): Promise<NextResponse> {
  try {
    const session = requireUser(req);
    const body: unknown = await req.json().catch(() => null);
    const parsed = webhookSchema.safeParse(body);
    if (!parsed.success) throw new ApiError(400, zodMessage(parsed.error));

    const existing = await prisma.webhook.findFirst({ where: { userId: session.userId } });
    const webhook = existing
      ? await prisma.webhook.update({
          where: { id: existing.id },
          data: { url: parsed.data.url, isActive: true },
        })
      : await prisma.webhook.create({
          data: { userId: session.userId, url: parsed.data.url, secret: `whsec_${randomId(24)}` },
        });
    return NextResponse.json({ webhook: webhookView(webhook) });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(req: NextRequest): Promise<NextResponse> {
  try {
    const session = requireUser(req);
    await prisma.webhook.deleteMany({ where: { userId: session.userId } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}

/** Send a test event to the saved webhook and return the delivery status. */
export async function POST(req: NextRequest): Promise<NextResponse> {
  try {
    const session = requireUser(req);
    const webhook = await prisma.webhook.findFirst({ where: { userId: session.userId, isActive: true } });
    if (!webhook) throw new ApiError(400, "Save a webhook URL first");
    try {
      const delivery = await sendTestWebhook(session.userId);
      return NextResponse.json({ delivery });
    } catch (error) {
      throw new ApiError(400, error instanceof Error ? error.message : "Could not send the test webhook");
    }
  } catch (error) {
    return errorResponse(error);
  }
}
