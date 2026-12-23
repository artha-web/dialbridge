import { NextResponse, type NextRequest } from "next/server";
import { ApiError, errorResponse } from "@/lib/auth";
import { corsPreflight, requireApiKey } from "@/lib/api-auth";
import { v1SmsSchema, zodMessage } from "@/lib/validation";
import { sendSmsForUser } from "@/lib/sms-service";

export const dynamic = "force-dynamic";

export function OPTIONS(): NextResponse {
  return corsPreflight();
}

/**
 * POST /api/v1/sms
 * Body: { number: string, message: string }
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  try {
    const ctx = await requireApiKey(req);
    const body: unknown = await req.json().catch(() => null);
    const parsed = v1SmsSchema.safeParse(body);
    if (!parsed.success) throw new ApiError(400, zodMessage(parsed.error));
    try {
      const message = await sendSmsForUser(ctx.userId, parsed.data.number, parsed.data.message, "api_v1");
      return NextResponse.json({ sent: true, id: message.id, status: message.status }, { status: 202 });
    } catch (error) {
      throw new ApiError(409, error instanceof Error ? error.message : "Could not send SMS");
    }
  } catch (error) {
    return errorResponse(error);
  }
}
