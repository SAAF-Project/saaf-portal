import { describe, expect, it } from "vitest";
import type { JoinPlan } from "./join";
import { mergeAgent, normaliseManifest } from "./normalise";
import { islandLabeller, livingForPanel } from "./panel";
import type { LivingMapPayload } from "./types";

// Synthetic data only.

const plans: JoinPlan[] = [
  { slug: "p1", title: "Plan one", stage: 3, stage_key: "ready", part: "planning", track_source: "workstreams", repo: { name: "alpha", url: "u", source: "s" }, repo_alternatives: [] },
  { slug: "p2", title: "Plan two", stage: 2, stage_key: "building", part: "planning", track_source: "workstreams", repo: null, repo_alternatives: [] },
];
const parts = [{ id: "planning", name: "Planning" }];
const agent = (slug: string, over: Record<string, unknown> = {}) => mergeAgent(`SAAF-Project/${slug}`, undefined, normaliseManifest({ name: slug, island: "planning", maturity: "ready", ...over }), "read");
const payload = (agents = [agent("alpha"), agent("beta")]): LivingMapPayload => ({
  meta: { generated_at: "2026-11-29T22:19:42+00:00", islands: [{ id: "collection", label: "Collection (from the map)" }, { id: "planning", label: "Map's own label" }], maturity_levels: [], summary: null },
  agents,
  source: "live",
  manifests_read: 2,
  manifests_unreadable: 0,
});

describe("livingForPanel", () => {
  it("is undefined while there is nothing to show, so the panel stays as it was", () => {
    expect(livingForPanel({ plans, parts }, null)).toBeUndefined();
    expect(livingForPanel({ plans, parts }, payload([]))).toBeUndefined();
  });

  it("joins the agents with the plans once, and keeps the date of the public map", () => {
    const living = livingForPanel({ plans, parts }, payload())!;
    expect(living.agentsOf.get("p1")?.map((a) => a.name)).toEqual(["alpha"]);
    expect(living.agentsOf.has("p2")).toBe(false);
    expect(living.planOf.get("saaf-project/alpha")?.slug).toBe("p1");
    expect(living.planOf.has("saaf-project/beta")).toBe(false);
    expect(living.byRepo.get("saaf-project/beta")?.name).toBe("beta");
    expect(living.mapDate).toBe("2026-11-29T22:19:42+00:00");
  });
});

describe("islandLabeller", () => {
  it("prefers the project's own names, falls back to the map's labels, then to the id", () => {
    const label = islandLabeller(payload(), parts);
    expect(label("planning")).toBe("Planning");
    expect(label("collection")).toBe("Collection (from the map)");
    expect(label("unknown-part")).toBe("unknown-part");
    expect(label(null)).toBe("not stated");
    expect(islandLabeller(null, parts)("planning")).toBe("Planning");
  });
});
