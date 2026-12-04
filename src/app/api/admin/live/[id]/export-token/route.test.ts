import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LiveError } from "@/lib/live/domain";
import { authorizedExport, assertPresenter } from "@/lib/live/security";

const mocks = vi.hoisted(() => ({ username: vi.fn(), snapshot: vi.fn() }));
vi.mock("@/lib/live/http", () => ({
  username: mocks.username,
  errorResponse: (error: { message: string; status: number }) =>
    Response.json({ error: error.message }, { status: error.status }),
}));
vi.mock("@/lib/live/service", () => ({ adminSnapshot: mocks.snapshot }));
import { GET } from "./route";

const download = () => GET(new Request("https://saaf.test/api/admin/live/event/export-token"),
  { params: Promise.resolve({ id: "event" }) });

describe("owner export credential download", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv("LIVE_EXPORT_SECRET", "synthetic-export-secret-at-least-32-characters");
    vi.stubEnv("LIVE_PRESENTER_SECRET", "synthetic-presenter-secret-at-least-32-characters");
    mocks.username.mockResolvedValue("owner");
    mocks.snapshot.mockResolvedValue({ event: { code: "test-film" }, is_owner: true });
  });
  afterEach(() => vi.unstubAllEnvs());

  it("rejects anonymous access and checks the requested event for the signed-in user", async () => {
    mocks.username.mockRejectedValue(new LiveError("Login required", 401));
    expect((await download()).status).toBe(401);
    expect(mocks.snapshot).not.toHaveBeenCalled();
  });
  it("rejects an operator who is not the owner", async () => {
    mocks.snapshot.mockResolvedValue({ event: { code: "test-film" }, is_owner: false });
    expect((await download()).status).toBe(403);
    expect(mocks.snapshot).toHaveBeenCalledWith("event", "owner");
  });
  it("fails closed when the server export secret is missing", async () => {
    vi.stubEnv("LIVE_EXPORT_SECRET", "");
    expect((await download()).status).toBe(404);
  });
  it("downloads an uncached read-only token for this event only", async () => {
    const response = await download();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("content-disposition")).toContain("attachment;");
    const token = (await response.text()).trim();
    expect(token).toMatch(/^[a-f0-9]{64}$/);
    const request = new Request("https://saaf.test", { headers: { authorization: "Bearer " + token } });
    expect(authorizedExport(request, "test-film")).toBe(true);
    expect(authorizedExport(request, "other-event")).toBe(false);
    expect(() => assertPresenter(request, "test-film")).toThrow();
  });
});
