// Private review data must never be bundled into a client component.
import "server-only";
import { createHash } from "node:crypto";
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
  const names = new Set<string>();
  for (const row of value.reviews) {
    if (!row || typeof row !== "object" || typeof row.repo !== "string" || !/^[A-Za-z0-9_.-]+$/.test(row.repo) ||
        !["reviewed", "borderline", "not-yet"].includes(row.verdict) || typeof row.category !== "string" ||
        (row.tags !== undefined && (!Array.isArray(row.tags) || !row.tags.every((tag: unknown) => typeof tag === "string"))) ||
        !row.quality || typeof row.quality.hasTests !== "boolean" || typeof row.quality.hasSamples !== "boolean" ||
        (row.quality.testCount !== undefined && (!Number.isInteger(row.quality.testCount) || row.quality.testCount < 0)) ||
        (row.quality.notes !== undefined && typeof row.quality.notes !== "string")) return null;
    const name = row.repo.toLowerCase();
    if (names.has(name)) return null;
    names.add(name);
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

export interface ReviewSnapshot {
  agents: Record<string, ReviewedAgent>;
  revision: string;
  sourceStatus: "public_only" | "private_loaded" | "unavailable";
}

/** Read each source once. Bind every derived cache to these exact effective records. */
export function getReviewSnapshot(privateFile = process.env.SAAF_PRIVATE_AGENT_REVIEWS_FILE): ReviewSnapshot {
  if (typeof window !== "undefined") throw new Error("Review registry is server-side only");
  const publicRows = parseRegistry(publicRegistry);
  let rows = [...(publicRows ?? [])];
  let sourceStatus: ReviewSnapshot["sourceStatus"] = publicRows ? "public_only" : "unavailable";
  if (privateFile) {
    const file = externalReviewFile(privateFile);
    let privateRows: AgentReviewRecord[] | null = null;
    if (file) {
      try { privateRows = parseRegistry(JSON.parse(readFileSync(/* turbopackIgnore: true */ file, "utf8"))); }
      catch { /* Do not expose source paths/content or restore an overridden public verdict. */ }
    }
    if (!privateRows || !publicRows) {
      rows = [];
      sourceStatus = "unavailable";
    } else {
      rows.push(...privateRows);
      sourceStatus = "private_loaded";
    }
  }
  const agents: Record<string, ReviewedAgent> = Object.create(null);
  for (const row of rows) {
    // GitHub repository identity is case insensitive, including revocations.
    const name = row.repo.toLowerCase();
    if (row.verdict !== "reviewed") { delete agents[name]; continue; }
    agents[name] = { category: row.category, tags: row.tags, quality: row.quality };
  }
  // Cache identity only, not a signature or independent assessment attestation.
  const revision = createHash("sha256").update(JSON.stringify({ agents, sourceStatus })).digest("hex");
  return { agents, revision, sourceStatus };
}

/** Compatibility entry point for server callers that do not cache derived results. */
export function getReviewedAgents(privateFile = process.env.SAAF_PRIVATE_AGENT_REVIEWS_FILE): Record<string, ReviewedAgent> {
  return getReviewSnapshot(privateFile).agents;
}
