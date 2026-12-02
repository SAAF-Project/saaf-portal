import { describe, expect, it } from "vitest";
import type { RepoStandards } from "../../../lib/repo-standards";
import { buildItems, coverage, itemForPlan, layerCounts, type ItemPlan } from "./items";
import { mergeAgent, normaliseManifest, parseMapAgent } from "./normalise";

// Synthetic data only.

const PARTS = new Set(["planning", "collection"]);
const plan = (slug: string, over: Partial<ItemPlan> = {}): ItemPlan => ({
  slug, title: `Plan ${slug}`, stage: 3, stage_key: "ready", part: "planning", track_source: "workstreams", repo: null, repo_alternatives: [],
  kind: "agent", repo_status: "missing", problem_summary: "", session: "s", status: "Draft", ...over,
});
const repoRef = (name: string) => ({ name, url: `https://github.com/SAAF-Project/${name}`, source: "s" });
const agent = (slug: string, over: Record<string, unknown> = {}) => mergeAgent(`SAAF-Project/${slug}`, undefined, normaliseManifest({ name: slug, island: "planning", maturity: "ready", ...over }), "read");
const ghost = mergeAgent("SAAF-Project/ghost", parseMapAgent({ repo: "SAAF-Project/ghost", status: "unmapped" })!, null, "absent");
const board = (name: string, yaml: boolean | null = false): RepoStandards => ({ name, url: `https://github.com/SAAF-Project/${name}`, private: true, pushed_at: "2026-11-29T10:00:00Z", checks: { "agent-yaml": yaml } });

const ids = (r: ReturnType<typeof buildItems>) => r.items.map((i) => i.id).sort();

describe("buildItems", () => {
  it("shows an agent, a repo without agent.yaml and a plan without a repo, each once", () => {
    const r = buildItems([agent("alpha")], [board("alpha", true), board("bare")], [plan("p-none")], PARTS);
    expect(ids(r)).toEqual(["agent:saaf-project/alpha", "plan:p-none", "repo:bare"]);
  });

  it("folds a plan into the agent or repo on its repo, whatever the case", () => {
    const plans = [plan("p1", { repo: repoRef("Alpha") }), plan("p2", { repo: repoRef("BARE"), part: "collection" })];
    const r = buildItems([agent("alpha")], [board("alpha", true), board("bare")], plans, PARTS);
    expect(ids(r)).toEqual(["agent:saaf-project/alpha", "repo:bare"]);
    const bare = r.items.find((i) => i.id === "repo:bare")!;
    expect(bare).toMatchObject({ kind: "repo", part: "collection", plan: { slug: "p2", primary: true }, agentYaml: "missing" });
  });

  it("keeps a plan as its own item when its repo is neither an agent nor on the board", () => {
    const r = buildItems([agent("alpha")], [board("alpha", true)], [plan("p1", { repo: repoRef("outside-the-org") })], PARTS);
    expect(ids(r)).toContain("plan:p1");
  });

  it("without a list of repos, plans on repos that are not agents stay visible as plans", () => {
    const r = buildItems([agent("alpha")], null, [plan("p1", { repo: repoRef("bare") })], PARTS);
    expect(ids(r)).toEqual(["agent:saaf-project/alpha", "plan:p1"]);
  });

  it("does not show a repo twice when an agent stands on it, and tells what the board says about agent.yaml", () => {
    const r = buildItems([agent("alpha")], [board("alpha", true), board("template", true), board("unchecked", null), board("bare", false)], [], PARTS);
    const repos = r.items.filter((i) => i.kind === "repo");
    expect(repos.map((i) => [i.title, i.kind === "repo" && i.agentYaml])).toEqual([["template", "unusable"], ["unchecked", "unknown"], ["bare", "missing"]]);
  });

  it("with discovery off, a repo that has an agent.yaml but is not on the public map is \"unlisted\", not \"unusable\"", () => {
    const r = buildItems([agent("alpha")], [board("alpha", true), board("template", true), board("bare", false)], [], PARTS, false);
    const repos = r.items.filter((i) => i.kind === "repo");
    expect(repos.map((i) => [i.title, i.kind === "repo" && i.agentYaml])).toEqual([["template", "unlisted"], ["bare", "missing"]]);
  });

  it("places an item in a part only when that part is a column", () => {
    const r = buildItems(
      [agent("a", { island: "planning" }), agent("b", { island: "somewhere" }), ghost],
      [],
      [plan("in", { part: "collection" }), plan("quarry", { part: "quarry" })],
      PARTS,
    );
    const part = (id: string) => r.items.find((i) => i.id === id)!.part;
    expect([part("agent:saaf-project/a"), part("agent:saaf-project/b"), part("agent:saaf-project/ghost"), part("plan:in"), part("plan:quarry")]).toEqual(["planning", null, null, "collection", null]);
  });

  it("gives an agent its plan and the differences with it", () => {
    const r = buildItems([agent("alpha", { island: "collection" })], [], [plan("p1", { repo: repoRef("alpha"), part: "planning" })], PARTS);
    const item = r.items[0];
    expect(item.kind === "agent" && item.plan?.slug).toBe("p1");
    expect(item.kind === "agent" && item.mismatches.map((m) => m.field)).toEqual(["island"]);
  });
});

describe("coverage", () => {
  it("counts repos with an agent.yaml, plans with code and confirmed agents", () => {
    const c = coverage(
      [agent("a", { confirmed: true }), agent("b", { confirmed: false }), ghost],
      [board("a", true), board("b", true), board("c", false), board("d", null)],
      [{ repo_status: "dedicated" }, { repo_status: "main-repo" }, { repo_status: "duplicate" }, { repo_status: "missing" }, { repo_status: "not-needed" }],
    );
    expect(c).toEqual({ repos: { withAgentYaml: 2, total: 4 }, plans: { withCode: 3, total: 4 }, agents: { confirmed: 1, total: 2 } });
  });

  it("has no repo figure while the list of repos is not there", () => {
    expect(coverage([], null, []).repos).toBeNull();
  });
});

describe("layerCounts and itemForPlan", () => {
  const r = buildItems([agent("alpha"), agent("copy"), ghost], [board("bare")], [plan("p1", { repo: repoRef("alpha"), repo_alternatives: [repoRef("copy")] }), plan("p2", { repo: repoRef("bare") }), plan("p3")], PARTS);

  it("counts the three layers, without the dependency ghosts", () => {
    expect(layerCounts(r.items)).toEqual({ agents: 2, repos: 1, plans: 1 });
  });

  it("finds the item that stands for a plan: its own repo's agent first", () => {
    expect(itemForPlan(r.items, "p1")?.id).toBe("agent:saaf-project/alpha");
    expect(itemForPlan(r.items, "p2")?.id).toBe("repo:bare");
    expect(itemForPlan(r.items, "p3")?.id).toBe("plan:p3");
    expect(itemForPlan(r.items, "nope")).toBeUndefined();
  });
});
