import { NextRequest, NextResponse } from "next/server";
import { unstable_cache } from "next/cache";
import { publicSnapshot } from "@/lib/live/service";
import { errorResponse } from "@/lib/live/http";
import { tokenHash } from "@/lib/live/security";
const cached = unstable_cache(publicSnapshot, ["saaf-live-public-v1"], { revalidate: 1 });
export async function GET(request: NextRequest, context: { params: Promise<{code: string}> }) {
  try {
    const { code } = await context.params;
    const data = await cached(code.toLowerCase());
    const etag = '"' + tokenHash(JSON.stringify(data)) + '"';
    const headers = { ETag: etag, "Cache-Control": "public, max-age=0, s-maxage=1, must-revalidate" };
    if (request.headers.get("if-none-match") === etag) return new NextResponse(null, { status: 304, headers });
    return NextResponse.json(data, { headers });
  } catch (error) { return errorResponse(error, true); }
}
