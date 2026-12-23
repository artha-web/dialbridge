import { NextResponse, type NextRequest } from "next/server";
import { ApiError, errorResponse, requireUser } from "@/lib/auth";
import { smsSendSchema, zodMessage } from "@/lib/validation";
import { getSmsViews, sendSmsForUser } from "@/lib/sms-service";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest): Promise<NextResponse> {
  try {
    const session = requireUser(req);
    return NextResponse.json({ messages: await getSmsViews(session.userId) });
  } catch (error) {
    return errorResponse(error);
  }
}

/** Send an SMS to a consented contact through the paired phone. */
export async function POST(req: NextRequest): Promise<NextResponse> {
  try {
    const session = requireUser(req);
    const body: unknown = await req.json().catch(() => null);
    const parsed = smsSendSchema.safeParse(body);
    if (!parsed.success) throw new ApiError(400, zodMessage(parsed.error));
    try {
      const message = await sendSmsForUser(session.userId, parsed.data.to, parsed.data.message, "dashboard_sms");
      return NextResponse.json({ message }, { status: 201 });
    } catch (error) {
      throw new ApiError(409, error instanceof Error ? error.message : "Could not send SMS");
    }
  } catch (error) {
    return errorResponse(error);
  }
}
