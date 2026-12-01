import { NextRequest, NextResponse } from "next/server";
import { adminSnapshot, exportCsv, resultExport } from "@/lib/live/service";
import { errorResponse, username } from "@/lib/live/http";
export async function GET(request: NextRequest, context: { params: Promise<{id: string}> }) {
  try {
    const { event } = await adminSnapshot((await context.params).id, await username());
    const data = await resultExport(event.code);
    const csv = request.nextUrl.searchParams.get("format") === "csv";
    return new NextResponse(csv ? exportCsv(data) : JSON.stringify(data, null, 2), { headers: { "Cache-Control": "no-store", "Content-Type": csv ? "text/csv; charset=utf-8" : "application/json", "Content-Disposition": 'attachment; filename="saaf-live-' + event.code + (csv ? '.csv"' : '.json"') } });
  } catch (error) { return errorResponse(error); }
}
