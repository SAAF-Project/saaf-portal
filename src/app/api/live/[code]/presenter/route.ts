import { NextResponse } from "next/server";
import { body, errorResponse } from "@/lib/live/http";
import { presenterStatus, presenterTransition } from "@/lib/live/service";
import { assertPresenter } from "@/lib/live/security";
import { text } from "@/lib/live/domain";
type Context = {params:Promise<{code:string}>};
const headers = {"Cache-Control":"no-store"};
export async function GET(request:Request, context:Context) {
  try {
    const code = (await context.params).code.toLowerCase();
    assertPresenter(request,code);
    const question = text(new URL(request.url).searchParams.get("question"),"Vraagcode",30);
    return NextResponse.json(await presenterStatus(code,question),{headers});
  } catch (error) { return errorResponse(error); }
}
export async function POST(request:Request, context:Context) {
  try {
    const code = (await context.params).code.toLowerCase();
    assertPresenter(request,code);
    const input = await body(request);
    const question = text(input.question,"Vraagcode",30);
    return NextResponse.json(await presenterTransition(code,question,input.action),{headers});
  } catch (error) { return errorResponse(error); }
}
