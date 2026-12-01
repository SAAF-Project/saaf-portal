import { NextResponse } from "next/server";
import { administer, adminSnapshot } from "@/lib/live/service";
import { assertOrigin } from "@/lib/live/security";
import { body, errorResponse, username } from "@/lib/live/http";
export async function GET(_request: Request, context: { params: Promise<{id: string}> }) {
  try { return NextResponse.json(await adminSnapshot((await context.params).id, await username()), { headers: { "Cache-Control": "no-store" } }); }
  catch (error) { return errorResponse(error); }
}
export async function POST(request: Request, context: { params: Promise<{id: string}> }) {
  try {
    assertOrigin(request);
    const operator = await username();
    return NextResponse.json(await administer((await context.params).id, operator, await body(request,65000)), { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return errorResponse(error); }
}
