import { describe, expect, it } from "vitest";
import { joinPlansAndAgents, type JoinPlan } from "./join";
import { mergeAgent, normaliseManifest } from "./normalise";
import type { LivingMapAgent } from "./types";

// Synthetic plans and agents only.

const plan = (slug: string, over: Partial<JoinPlan> = {}): JoinPlan => ({
  slug,
  title: `Plan ${slug}`,
  stage: 3,
  stage_key: "ready",
  part: "planning",
  track_source: "workstreams",
  repo: null,
  repo_alternatives: [],
  ...over,
});
const repo = (name: string) => ({ name, url: `https://github.com/SAAF-Project/${name}`, source: "plan-metadata" });
const agent = (slug: string, manifest: Record<string, unknown> = {}): LivingMapAgent =>
  mergeAgent(`SAAF-Project/${slug}`, undefined, normaliseManifest({ name: slug, island: "planning", maturity: "ready", ...manifest }), "read");

describe("joinPlansAndAgents", () => {
  it("joins on the repo name, whatever the case or the owner", () => {
    const j = joinPlansAndAgents([plan("p1", { repo: repo("Alpha") })], [agent("alpha")]);
    expect(j.planOf.get("saaf-project/alpha")).toEqual({ slug: "p1", title: "Plan p1", stage_key: "ready", primary: true });
    expect(j.agentsOf.get("p1")?.map((a) => a.name)).toEqual(["alpha"]);
    expect(j.onlyAgents).toEqual([]);
    expect(j.onlyPlans).toEqual([]);
  });

  it("puts a plan's own repo before its alternatives, and joins both", () => {
    const p = plan("p1", { repo: repo("main-one"), repo_alternatives: [repo("copy")] });
    const j = joinPlansAndAgents([p], [agent("copy"), agent("main-one")]);
    expect(j.agentsOf.get("p1")?.map((a) => a.name)).toEqual(["main-one", "copy"]);
    expect(j.planOf.get("saaf-project/copy")?.primary).toBe(false);
  });

  it("gives a repo to the plan that owns it when another plan only lists it as an alternative", () => {
    const owner = plan("owner", { repo: repo("shared") });
    const other = plan("other", { repo: repo("elsewhere"), repo_alternatives: [repo("shared")] });
    const j = joinPlansAndAgents([other, owner], [agent("shared")]);
    expect(j.planOf.get("saaf-project/shared")?.slug).toBe("owner");
  });

  it("separates agents without a plan from plans whose repo is not an agent", () => {
    const j = joinPlansAndAgents([plan("p1", { repo: repo("not-an-agent") }), plan("p2")], [agent("lonely")]);
    expect(j.onlyAgents.map((a) => a.name)).toEqual(["lonely"]);
    expect(j.onlyPlans.map((p) => p.slug)).toEqual(["p1"]); // p2 has no repo at all, so it is not a plan waiting for an agent
  });

  describe("mismatches", () => {
    const one = (p: Partial<JoinPlan>, a: Record<string, unknown>) => {
      const j = joinPlansAndAgents([plan("p1", { repo: repo("x"), ...p })], [agent("x", a)]);
      return j.mismatches.get("saaf-project/x") ?? [];
    };

    it("finds an agent whose island is not the plan's part", () => {
      expect(one({ part: "monitoring" }, { island: "planning" })).toEqual([{ field: "island", agent: "planning", plan: "monitoring", planProposed: false }]);
    });

    it("finds an agent whose maturity is not the plan's stage, when both can say it", () => {
      expect(one({ stage_key: "ready" }, { maturity: "improving" })).toEqual([{ field: "maturity", agent: "improving", plan: "ready", planProposed: false }]);
    });

    it("says when the plan's part is only a proposal", () => {
      expect(one({ part: "monitoring", track_source: "proposed" }, { island: "planning" })[0].planProposed).toBe(true);
    });

    it("does not compare what cannot be compared", () => {
      expect(one({ stage_key: "draft-plan" }, { maturity: "building" })).toEqual([]); // a plan stage before any repo
      expect(one({ part: "quarry" }, { island: "planning" })).toEqual([]); // the plan is not placed yet
      expect(one({}, { island: undefined, maturity: undefined })).toEqual([]); // the agent says nothing
    });

    it("finds nothing when they agree", () => {
      expect(one({}, {})).toEqual([]);
    });
  });
});
