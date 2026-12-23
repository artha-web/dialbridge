import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { ApiError, errorResponse, requireUser } from "@/lib/auth";
import { contactUpdateSchema, zodMessage } from "@/lib/validation";
import { logConsent } from "@/lib/compliance";
import { emitToUserRoom } from "@/lib/realtime";

export async function PATCH(
  req: NextRequest,
  context: { params: { id: string } },
): Promise<NextResponse> {
  try {
    const session = requireUser(req);
    const body: unknown = await req.json().catch(() => null);
    const parsed = contactUpdateSchema.safeParse(body);
    if (!parsed.success) throw new ApiError(400, zodMessage(parsed.error));
    const input = parsed.data;

    const existing = await prisma.contact.findFirst({
      where: { id: context.params.id, userId: session.userId },
    });
    if (!existing) throw new ApiError(404, "Contact not found");

    const now = new Date();
    const contact = await prisma.contact.update({
      where: { id: existing.id },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.consent !== undefined
          ? {
              consent: input.consent,
              consentAt: input.consent ? (existing.consentAt ?? now) : null,
              consentSource:
                input.consentSource ??
                (input.consent ? existing.consentSource ?? "Manual entry" : existing.consentSource),
            }
          : {}),
        ...(input.consentSource !== undefined ? { consentSource: input.consentSource } : {}),
        ...(input.isDND !== undefined ? { isDND: input.isDND } : {}),
        ...(input.isOptedOut !== undefined ? { isOptedOut: input.isOptedOut } : {}),
      },
    });

    if (input.consent !== undefined && input.consent !== existing.consent) {
      await logConsent(
        session.userId,
        contact.phone,
        input.consent ? "CONSENT_GRANTED" : "CONSENT_REVOKED",
        input.consentSource ?? "dashboard",
      );
    }
    if (input.isDND !== undefined && input.isDND !== existing.isDND) {
      await logConsent(session.userId, contact.phone, input.isDND ? "DND_SET" : "DND_CLEARED", "dashboard");
    }
    if (input.isOptedOut !== undefined && input.isOptedOut !== existing.isOptedOut) {
      await logConsent(
        session.userId,
        contact.phone,
        input.isOptedOut ? "OPT_OUT" : "OPT_OUT_CLEARED",
        "dashboard",
      );
    }

    await emitToUserRoom(session.userId, "contacts:update", { at: Date.now() });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: { id: string } },
): Promise<NextResponse> {
  try {
    const session = requireUser(req);
    const existing = await prisma.contact.findFirst({
      where: { id: context.params.id, userId: session.userId },
    });
    if (!existing) throw new ApiError(404, "Contact not found");
    await prisma.contact.delete({ where: { id: existing.id } });
    await logConsent(session.userId, existing.phone, "CONTACT_DELETED", "dashboard");
    await emitToUserRoom(session.userId, "contacts:update", { at: Date.now() });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
