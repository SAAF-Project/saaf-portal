// Private review data must never be bundled into a client component.
import "server-only";
import { readFileSync, realpathSync } from "node:fs";
import { isAbsolute, relative, sep } from "node:path";
import publicRegistry from "../../public/data/agent-reviews.json";

export interface ReviewedAgent {
  category: string;
  tags?: string[];
  quality: { hasTests: boolean; testCount?: number; hasSamples: boolean; notes?: string };
}

interface AgentReviewRecord extends ReviewedAgent { repo: string; verdict: string }

export function parseRegistry(value: unknown): AgentReviewRecord[] | null {
  if (!value || typeof value !== "object" || !("reviews" in value) || !Array.isArray(value.reviews)) return null;
  const rows: AgentReviewRecord[] = [];
  for (const row of value.reviews) {
    if (!row || typeof row !== "object" || typeof row.repo !== "string" || !/^[A-Za-z0-9_.-]+$/.test(row.repo) ||
        !["reviewed", "borderline", "not-yet"].includes(row.verdict) || typeof row.category !== "string" ||
        (row.tags !== undefined && (!Array.isArray(row.tags) || !row.tags.every((tag: unknown) => typeof tag === "string"))) ||
        !row.quality || typeof row.quality.hasTests !== "boolean" || typeof row.quality.hasSamples !== "boolean" ||
        (row.quality.testCount !== undefined && (!Number.isInteger(row.quality.testCount) || row.quality.testCount < 0)) ||
        (row.quality.notes !== undefined && typeof row.quality.notes !== "string")) return null;
    rows.push(row as AgentReviewRecord);
  }
  return rows;
}

/** The optional deployment file must resolve outside the public repository, including symlinks. */
export function externalReviewFile(file: string, root = process.cwd()): string | null {
  if (!isAbsolute(file)) return null;
  try {
    const realFile = realpathSync(/* turbopackIgnore: true */ file);
    const inside = relative(realpathSync(/* turbopackIgnore: true */ root), realFile);
    return inside === ".." || inside.startsWith(`..${sep}`) || isAbsolute(inside) ? realFile : null;
  } catch { return null; }
}

/** Called only behind the existing session checks in the library/leaderboard/repo-claims APIs. */
export function getReviewedAgents(privateFile = process.env.SAAF_PRIVATE_AGENT_REVIEWS_FILE): Record<string, ReviewedAgent> {
  if (typeof window !== "undefined") throw new Error("Review registry is server-side only");
  const rows = [...(parseRegistry(publicRegistry) ?? [])];
  if (privateFile) {
    const file = externalReviewFile(privateFile);
    if (file) {
      try { rows.push(...(parseRegistry(JSON.parse(readFileSync(/* turbopackIgnore: true */ file, "utf8"))) ?? [])); }
      catch { /* Missing/invalid source never fabricates a reviewed verdict. */ }
    }
  }
  const map: Record<string, ReviewedAgent> = Object.create(null);
  for (const row of rows) {
    // A later private record may revoke an older public verdict.
    if (row.verdict !== "reviewed") { delete map[row.repo]; continue; }
    map[row.repo] = { category: row.category, tags: row.tags, quality: row.quality };
  }
  return map;
}
