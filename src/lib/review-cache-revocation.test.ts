import { afterEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NextRequest } from "next/server";
import type { ReviewedAgent } from "./agent-reviews";

const mocks = vi.hoisted(() => ({ library: vi.fn(), contributions: vi.fn(), merged: vi.fn() }));
vi.mock("next-auth", () => ({ getServerSession: async () => ({ user: { githubUsername: "synthetic-user" } }) }));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/github", () => ({ fetchAgentLibrary: mocks.library, fetchAgentContributions: mocks.contributions, fetchMergedPRs: mocks.merged, repoHasAuditCriteria: async () => true }));
vi.mock("@/lib/prisma", () => ({ getPrisma: () => ({ repoClaim: { findMany: async () => [] } }) }));
vi.mock("@/lib/progress-data", () => ({ loadPlans: async () => ({ data: [] }) }));
import { GET as library } from "../app/api/agent-library/route";
import { GET as leaderboard } from "../app/api/leaderboard/route";
import { GET as claims } from "../app/api/repo-claims/route";

const name = "synthetic-private-agent";
const dirs: string[] = [];
afterEach(() => {
  vi.unstubAllEnvs(); vi.restoreAllMocks();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("authenticated derived review caches", () => {
  it("revokes library, claim readiness and bonus on the next request within their cache TTL", async () => {
    // Keep time fixed: any invalidation must come from the effective source, not TTL expiry.
    vi.spyOn(Date, "now").mockReturnValue(1_000_000);
    const dir = mkdtempSync(join(tmpdir(), "saaf-review-cache-")); dirs.push(dir);
    const file = join(dir, "reviews.json");
    vi.stubEnv("SAAF_PRIVATE_AGENT_REVIEWS_FILE", file);
    const write = (verdict: string) => writeFileSync(file, JSON.stringify({ reviews: [{ repo: name, verdict, category: "synthetic", quality: { hasTests: true, hasSamples: true } }] }));
    mocks.library.mockImplementation(async (reviews: Record<string, ReviewedAgent>) => [{ name, description: "synthetic", htmlUrl: "https://example.invalid/agent", language: "TypeScript", status: reviews[name] ? "reviewed" : "not-reviewed" }]);
    mocks.contributions.mockImplementation(async (reviews: Record<string, ReviewedAgent>) => ({ "synthetic-user": { repos: [{ name, status: reviews[name] ? "reviewed" : "not-reviewed", reviewed: Boolean(reviews[name]) }], linesChanged: 0 } }));
    mocks.merged.mockResolvedValue({});
    const assertState = async (reviewed: boolean) => {
      const lib = await library(); expect(lib.status).toBe(200);
      expect((await lib.json())[0].status).toBe(reviewed ? "reviewed" : "not-reviewed");
      const claim = await claims(); expect(claim.status).toBe(200);
      expect((await claim.json())[0]).toMatchObject({ reviewed, ready: reviewed });
      const board = await leaderboard(new NextRequest("http://localhost/api/leaderboard")); expect(board.status).toBe(200);
      const score = (await board.json()).scores[0];
      expect(score.agentPoints).toBe(reviewed ? 20 : 8);
    };
    write("reviewed"); await assertState(true);
    await assertState(true);
    expect(mocks.library).toHaveBeenCalledTimes(2); // separate library and claims caches
    expect(mocks.contributions).toHaveBeenCalledTimes(1);
    write("not-yet"); await assertState(false);
    write("reviewed"); await assertState(true);
    writeFileSync(file, "invalid"); await assertState(false);
    write("reviewed"); await assertState(true);
    rmSync(file); await assertState(false);
    expect(mocks.library).toHaveBeenCalledTimes(12);
    expect(mocks.contributions).toHaveBeenCalledTimes(6);
    expect(mocks.merged).toHaveBeenCalledTimes(1); // unrelated PR cache remains valid
  });
});
