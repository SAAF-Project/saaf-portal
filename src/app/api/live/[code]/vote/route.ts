import { NextRequest, NextResponse } from "next/server";
import { vote } from "@/lib/live/service";
import { assertOrigin } from "@/lib/live/security";
import { body, errorResponse, guestToken } from "@/lib/live/http";
import { text } from "@/lib/live/domain";
export async function POST(request: NextRequest, context: { params: Promise<{code: string}> }) {
  try {
    assertOrigin(request);
    const { code: raw } = await context.params;
    const code = raw.toLowerCase();
    const input = await body(request);
    const result = await vote(code, guestToken(request, code), text(input.question_id, "Vraag-ID", 100), input.value);
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return errorResponse(error, true); }
}
