import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { fetchAgentLibrary, type AgentRepo } from "@/lib/github";

import { getReviewSnapshot } from "@/lib/agent-reviews";

let cached: { data: AgentRepo[]; ts: number; reviewRevision: string } | null = null;
const CACHE_TTL = 10 * 60_000;

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const reviews = getReviewSnapshot();
  if (cached && cached.reviewRevision === reviews.revision && Date.now() - cached.ts < CACHE_TTL) {
    return NextResponse.json(cached.data);
  }

  try {
    const data = await fetchAgentLibrary(reviews.agents);
    cached = { data, ts: Date.now(), reviewRevision: reviews.revision };
    return NextResponse.json(data);
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Failed" }, { status: 500 });
  }
}
