import { NextResponse } from "next/server";
import { createEvent, listEvents } from "@/lib/live/service";
import { assertOrigin } from "@/lib/live/security";
import { body, errorResponse, username } from "@/lib/live/http";
export async function GET() {
  try { return NextResponse.json(await listEvents(await username()), { headers: { "Cache-Control": "no-store" } }); }
  catch (error) { return errorResponse(error); }
}
export async function POST(request: Request) {
  try {
    assertOrigin(request);
    return NextResponse.json(await createEvent(await username(), await body(request)), { status: 201 });
  } catch (error) { return errorResponse(error); }
}
