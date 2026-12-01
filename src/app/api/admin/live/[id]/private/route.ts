import { NextResponse } from "next/server";
import { errorResponse, username } from "@/lib/live/http";
import { privateIntakeExport } from "@/lib/live/service";
export async function GET(_request:Request, context:{params:Promise<{id:string}>}) {
  try {
    return NextResponse.json(await privateIntakeExport((await context.params).id,await username()),{
      headers:{"Cache-Control":"no-store","Content-Disposition":'attachment; filename="afgeschermde-opvolging.json"'},
    });
  } catch (error) { return errorResponse(error); }
}
