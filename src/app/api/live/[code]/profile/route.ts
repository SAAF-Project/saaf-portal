import { NextRequest, NextResponse } from "next/server";
import { body, errorResponse, guestToken } from "@/lib/live/http";
import { saveProfile } from "@/lib/live/service";
import { assertOrigin } from "@/lib/live/security";
export async function POST(request:NextRequest, context:{params:Promise<{code:string}>}) {
  try {
    assertOrigin(request);
    const code = (await context.params).code.toLowerCase();
    return NextResponse.json(await saveProfile(code,guestToken(request,code),(await body(request)).profile),{
      headers:{"Cache-Control":"no-store"},
    });
  } catch (error) { return errorResponse(error, true); }
}
