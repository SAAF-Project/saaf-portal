import { NextRequest, NextResponse } from "next/server";
import { join } from "@/lib/live/service";
import { assertOrigin } from "@/lib/live/security";
import { cookieName, errorResponse, guestToken } from "@/lib/live/http";
export async function POST(request: NextRequest, context: { params: Promise<{code: string}> }) {
  try {
    assertOrigin(request);
    const { code: raw } = await context.params;
    const code = raw.toLowerCase();
    const token = await join(code, guestToken(request, code), request.headers.get("x-vercel-forwarded-for") || request.headers.get("x-forwarded-for")?.split(",")[0] || "local");
    const response = NextResponse.json({ joined: true }, { headers: { "Cache-Control": "no-store" } });
    response.cookies.set(cookieName(code), token, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict", path: "/api/live/" + code, maxAge: 60 * 60 * 24 * 7 });
    return response;
  } catch (error) { return errorResponse(error, true); }
}
