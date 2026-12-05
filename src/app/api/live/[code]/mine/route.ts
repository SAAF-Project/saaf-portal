import { NextRequest, NextResponse } from "next/server";
import { mine } from "@/lib/live/service";
import { errorResponse, guestToken } from "@/lib/live/http";
export async function GET(request: NextRequest, context: { params: Promise<{code: string}> }) {
  try {
    const { code: raw } = await context.params;
    const code = raw.toLowerCase();
    return NextResponse.json(await mine(code, guestToken(request, code)), { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return errorResponse(error, true); }
}
