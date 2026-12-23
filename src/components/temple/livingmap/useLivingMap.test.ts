import { beforeEach, describe, expect, it } from "vitest";
import { fetchLivingMap, resetLivingMapFetch } from "./useLivingMap";

const PAYLOAD = { meta: { generated_at: null, islands: [], maturity_levels: [], summary: null }, agents: [], source: "live", manifests_read: 0, manifests_unreadable: 0 };

function counting(status = 200) {
  let calls = 0;
  const fetchImpl = (async () => {
    calls++;
    return new Response(JSON.stringify(PAYLOAD), { status });
  }) as unknown as typeof fetch;
  return { fetchImpl, calls: () => calls };
}

beforeEach(() => resetLivingMapFetch());

describe("fetchLivingMap", () => {
  it("makes one request for a view and a panel that ask together, and asks again after a minute", async () => {
    const gh = counting();
    let t = 0;
    const [a, b] = await Promise.all([fetchLivingMap(gh.fetchImpl, () => t), fetchLivingMap(gh.fetchImpl, () => t)]);
    expect(a).toEqual(PAYLOAD);
    expect(b).toEqual(PAYLOAD);
    expect(gh.calls()).toBe(1);
    t = 61_000;
    await fetchLivingMap(gh.fetchImpl, () => t);
    expect(gh.calls()).toBe(2);
  });

  it("does not keep a failure", async () => {
    const failing = counting(401);
    expect(await fetchLivingMap(failing.fetchImpl)).toBeNull();
    await Promise.resolve(); // let the failure be forgotten
    const working = counting();
    expect(await fetchLivingMap(working.fetchImpl)).toEqual(PAYLOAD);
    expect(working.calls()).toBe(1);
  });
});
