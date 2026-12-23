import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { ApiError, errorResponse, requireUser } from "@/lib/auth";
import { contactSchema, zodMessage } from "@/lib/validation";
import { logConsent } from "@/lib/compliance";
import { maskPhone } from "@/lib/mask";
import { emitToUserRoom } from "@/lib/realtime";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest): Promise<NextResponse> {
  try {
    const session = requireUser(req);
    const search = (req.nextUrl.searchParams.get("search") ?? "").trim().slice(0, 40);
    const rows = await prisma.contact.findMany({
      where: {
        userId: session.userId,
        ...(search
          ? {
              OR: [
                { phone: { contains: search } },
                { name: { contains: search } },
              ],
            }
          : {}),
      },
      orderBy: { createdAt: "desc" },
      take: 500,
    });
    return NextResponse.json({
      contacts: rows.map((c) => ({
        id: c.id,
        name: c.name,
        phone: c.phone,
        maskedPhone: maskPhone(c.phone),
        consent: c.consent,
        consentSource: c.consentSource,
        consentAt: c.consentAt ? c.consentAt.toISOString() : null,
        isOptedOut: c.isOptedOut,
        isDND: c.isDND,
        createdAt: c.createdAt.toISOString(),
      })),
    });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  try {
    const session = requireUser(req);
    const body: unknown = await req.json().catch(() => null);
    const parsed = contactSchema.safeParse(body);
    if (!parsed.success) throw new ApiError(400, zodMessage(parsed.error));
    const input = parsed.data;

    const existing = await prisma.contact.findUnique({
      where: { userId_phone: { userId: session.userId, phone: input.phone } },
      select: { id: true },
    });
    if (existing) throw new ApiError(409, "This contact already exists");

    const now = new Date();
    const contact = await prisma.contact.create({
      data: {
        userId: session.userId,
        phone: input.phone,
        name: input.name,
        consent: input.consent,
        consentSource: input.consent ? input.consentSource || "Manual entry" : input.consentSource ?? null,
        consentAt: input.consent ? now : null,
        isDND: input.isDND,
        isOptedOut: input.isOptedOut,
      },
    });

    await logConsent(
      session.userId,
      contact.phone,
      input.consent ? "CONSENT_GRANTED" : "CONTACT_ADDED",
      contact.consentSource ?? "dashboard",
    );
    if (input.isDND) await logConsent(session.userId, contact.phone, "DND_SET", "dashboard");
    if (input.isOptedOut) await logConsent(session.userId, contact.phone, "OPT_OUT", "dashboard");

    await emitToUserRoom(session.userId, "contacts:update", { at: Date.now() });
    return NextResponse.json({ contact: { id: contact.id, phone: contact.phone, name: contact.name } }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
