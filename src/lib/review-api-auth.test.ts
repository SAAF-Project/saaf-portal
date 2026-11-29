import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ session: vi.fn(), library: vi.fn(), contributions: vi.fn(), merged: vi.fn(), prisma: vi.fn() }));
vi.mock("next-auth", () => ({ getServerSession: mocks.session }));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/github", () => ({ fetchAgentLibrary: mocks.library, fetchAgentContributions: mocks.contributions, fetchMergedPRs: mocks.merged, repoHasAuditCriteria: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ getPrisma: mocks.prisma }));
import { GET as library } from "../app/api/agent-library/route";
import { GET as leaderboard } from "../app/api/leaderboard/route";
import { GET as claims } from "../app/api/repo-claims/route";
import { NextRequest } from "next/server";
beforeEach(() => { vi.clearAllMocks(); mocks.session.mockResolvedValue(null); });
describe("review-bearing APIs", () => {
  it("rejects anonymous requests before loading private records or the database", async () => {
    expect((await library()).status).toBe(401);
    expect((await leaderboard(new NextRequest("http://localhost/api/leaderboard"))).status).toBe(401);
    expect((await claims()).status).toBe(401);
    for (const fn of [mocks.library, mocks.contributions, mocks.merged, mocks.prisma]) expect(fn).not.toHaveBeenCalled();
  });
});
