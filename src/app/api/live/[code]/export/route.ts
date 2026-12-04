import { NextResponse } from "next/server";
import { resultExport } from "@/lib/live/service";
import { authorizedExport } from "@/lib/live/security";
import { errorResponse } from "@/lib/live/http";
import { LiveError } from "@/lib/live/domain";
export async function GET(request: Request, context: { params: Promise<{code: string}> }) {
  try {
    const code = (await context.params).code.toLowerCase();
    if (!authorizedExport(request, code)) throw new LiveError("Ongeldige exporttoegang.", 401);
    return NextResponse.json(await resultExport(code), { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return errorResponse(error); }
}
