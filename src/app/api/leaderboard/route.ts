import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import {
  fetchMergedPRs,
  fetchAgentContributions,
  type PRCache,
  type AgentContributions,
} from "@/lib/github";
import { calculateScores, buildActivity } from "@/lib/scoring";
import type { Plan } from "@/types";
import { loadPlans } from "@/lib/progress-data";

import { getReviewSnapshot } from "@/lib/agent-reviews";

let cachedData: {
  prCache: PRCache;
  timestamp: number;
} | null = null;

let cachedAgent: {
  data: AgentContributions;
  reviewRevision: string;
  timestamp: number;
} | null = null;

const CACHE_TTL = 60_000;

async function getCachedPRs(): Promise<PRCache> {
  if (cachedData && Date.now() - cachedData.timestamp < CACHE_TTL) {
    return cachedData.prCache;
  }
  const prCache = await fetchMergedPRs();
  cachedData = { prCache, timestamp: Date.now() };
  return prCache;
}

async function getCachedAgentContributions(): Promise<AgentContributions> {
  const reviews = getReviewSnapshot();
  if (cachedAgent && cachedAgent.reviewRevision === reviews.revision && Date.now() - cachedAgent.timestamp < CACHE_TTL) {
    return cachedAgent.data;
  }
  const data = await fetchAgentContributions(reviews.agents);
  cachedAgent = { data, timestamp: Date.now(), reviewRevision: reviews.revision };
  return data;
}

async function loadPlansData(): Promise<Plan[]> {
  return (await loadPlans()).data as Plan[];
}

export async function GET(request: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const filter = request.nextUrl.searchParams.get("filter") || "all";

  try {
    const [prCache, agentContributions] = await Promise.all([
      getCachedPRs(),
      getCachedAgentContributions(),
    ]);
    const plansData = await loadPlansData();
    const scores = calculateScores(
      prCache,
      plansData,
      filter,
      agentContributions
    );
    const activity = buildActivity(prCache, filter);

    const totalPlanFiles = new Set<string>();
    for (const pr of Object.values(prCache)) {
      for (const f of pr.files) {
        if (
          /^plans\/.*\.md$/.test(f.filename) &&
          !f.filename.endsWith("README.md")
        ) {
          totalPlanFiles.add(f.filename);
        }
      }
    }

    return NextResponse.json({
      scores,
      activity,
      stats: {
        contributors: scores.length,
        mergedPRs: Object.keys(prCache).length,
        planFilesTouched: totalPlanFiles.size,
        totalPlans: plansData.length,
        agentBuilders: scores.filter((s) => s.agentPoints > 0).length,
      },
    });
  } catch (e) {
    const message = e instanceof Error ? e.message : "Unknown error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
