import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ session: vi.fn(), load: vi.fn() }));
vi.mock("next-auth", () => ({ getServerSession: mocks.session }));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/living-map", () => ({ loadLivingMap: mocks.load }));
import { GET } from "./route";

beforeEach(() => vi.clearAllMocks());

describe("/api/living-map", () => {
  it("refuses an anonymous request before it reads anything", async () => {
    mocks.session.mockResolvedValue(null);
    const res = await GET();
    expect(res.status).toBe(401);
    expect(mocks.load).not.toHaveBeenCalled();
  });

  it("serves a signed-in member the data, and tells shared caches not to keep it", async () => {
    mocks.session.mockResolvedValue({ user: { name: "member" } });
    mocks.load.mockResolvedValue({ agents: [], source: "live" });
    const res = await GET();
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await res.json()).toEqual({ agents: [], source: "live" });
  });
});
