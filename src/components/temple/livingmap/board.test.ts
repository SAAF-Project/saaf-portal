import { describe, expect, it } from "vitest";
import { agentTags, columnsFor, DEFAULT_LAYERS, focusKey, isFiltering, matchesAgent, matchesItem, NO_FILTER, NOT_PLACED, pickItem, selectedItemId, shownItem, toggle } from "./board";
import { buildItems, type ItemPlan } from "./items";
import { mergeAgent, normaliseManifest, parseMapAgent } from "./normalise";

// Synthetic data only.

const PARTS = [
  { id: "planning", name: "Planning", kind: "pillar" as const, position: 2 },
  { id: "foundation", name: "Shared Infrastructure", kind: "foundation" as const, position: 1 },
  { id: "quarry", name: "Not yet assigned", kind: "quarry" as const, position: 8 },
  { id: "annex", name: "Repo Annex", kind: "annex" as const, position: 9 },
];
const partIds = new Set(["planning", "foundation"]);
const own = (slug: string, over: Record<string, unknown> = {}) => mergeAgent(`SAAF-Project/${slug}`, undefined, normaliseManifest({ name: slug, island: "planning", maturity: "building", ...over }), "read");
const seed = (slug: string) => mergeAgent(`SAAF-Project/${slug}`, parseMapAgent({ repo: `SAAF-Project/${slug}`, name: slug, island: "planning", maturity: "ready", source_kind: "seed", confirmed: false, warnings: ["no mandate block", "second"] })!, null, "absent");
const ghost = mergeAgent("SAAF-Project/ghost", parseMapAgent({ repo: "SAAF-Project/ghost", status: "unmapped", warnings: ["x"] })!, null, "absent");
const repo = (name: string) => ({ name, url: "u", private: false, pushed_at: null, checks: { "agent-yaml": false } });
const plan = (slug: string, over: Partial<ItemPlan> = {}): ItemPlan => ({ slug, title: `Plan ${slug}`, stage: 2, stage_key: "building", part: "planning", track_source: "workstreams", repo: null, repo_alternatives: [], kind: "workflow", repo_status: "missing", problem_summary: "about audit samples", session: "s", status: "Draft", ...over });
const items = (agents = [own("alpha")], repos = [repo("bare")], plans = [plan("p1")]) => buildItems(agents, repos, plans, partIds).items;
const ALL = { agents: true, repos: true, plans: true };

describe("columnsFor", () => {
  it("makes a column per part in the order of the project, without the annex and the not-yet-assigned part, and keeps an empty part", () => {
    const cols = columnsFor(items([own("alpha")], [], [plan("p1")]), PARTS, ALL, NO_FILTER);
    expect(cols.map((c) => c.id)).toEqual(["foundation", "planning"]);
    expect(cols[0].agents).toEqual([]);
  });

  it("puts agents, repos and plans of a part in their own groups, sorted by name", () => {
    const planning = columnsFor(items([own("zeta"), own("alpha")], [repo("bare")], [plan("p1")]), PARTS, ALL, NO_FILTER).find((c) => c.id === "planning")!;
    expect(planning.agents.map((a) => a.title)).toEqual(["alpha", "zeta"]);
    expect(planning.plans.map((p) => p.title)).toEqual(["Plan p1"]);
    expect(planning.repos).toEqual([]); // the bare repo has no plan, so it has no part
  });

  it("collects what is not placed in a part in a last column, only when there is something", () => {
    const cols = columnsFor(items([own("alpha"), ghost], [repo("bare")], [plan("q", { part: "quarry" })]), PARTS, ALL, NO_FILTER);
    const loose = cols.at(-1)!;
    expect(loose).toMatchObject({ id: NOT_PLACED, title: "Not placed in a part yet" });
    expect([loose.agents.length, loose.repos.length, loose.plans.length]).toEqual([1, 1, 1]);
    expect(columnsFor(items([own("alpha")], [], []), PARTS, ALL, NO_FILTER).map((c) => c.id)).not.toContain(NOT_PLACED);
  });

  it("shows only the layers that are on, and counts what a switched-off layer holds", () => {
    const cols = columnsFor(items([own("alpha")], [repo("bare")], [plan("p1"), plan("p2")]), PARTS, DEFAULT_LAYERS, NO_FILTER);
    const planning = cols.find((c) => c.id === "planning")!;
    expect(planning.agents).toHaveLength(1);
    expect(planning.plans).toEqual([]);
    expect(planning.hidden).toEqual({ agents: 0, repos: 0, plans: 2 });
    expect(planning.total).toBe(1);
  });
});

describe("matchesItem", () => {
  const a = own("alpha", { description: "Builds a risk matrix", tags: ["RCM"], open_slots: 2, confirmed: true });
  const [agentItem, repoItem, planItem] = [items([a], [repo("sample-tool")], [plan("sampling")])[0], items([a], [repo("sample-tool")], [plan("sampling")])[1], items([a], [repo("sample-tool")], [plan("sampling")])[2]];

  it("keeps everything without a filter", () => {
    expect([agentItem, repoItem, planItem].every((i) => matchesItem(i, NO_FILTER))).toBe(true);
    expect(isFiltering(NO_FILTER)).toBe(false);
  });

  it("lets the search look in every kind of item", () => {
    expect([agentItem, repoItem, planItem].map((i) => matchesItem(i, { ...NO_FILTER, text: "sampl" }))).toEqual([false, true, true]);
    expect(matchesItem(planItem, { ...NO_FILTER, text: "audit samples" })).toBe(true); // the plan's summary
    expect(matchesItem(agentItem, { ...NO_FILTER, text: "RISK matrix" })).toBe(true);
  });

  it("keeps repos and plans out while a maturity or flag filter is on, because those are about agents", () => {
    expect(matchesItem(repoItem, { ...NO_FILTER, maturity: ["building"] })).toBe(false);
    expect(matchesItem(planItem, { ...NO_FILTER, flags: ["slots"] })).toBe(false);
    expect(matchesItem(agentItem, { ...NO_FILTER, maturity: ["building"], flags: ["slots"] })).toBe(true);
  });

  it("filters agents on maturity and needs every chosen flag to hold", () => {
    expect(matchesAgent(a, { ...NO_FILTER, maturity: ["tested"] }, false)).toBe(false);
    expect(matchesAgent(a, { ...NO_FILTER, flags: ["slots", "issues"] }, false)).toBe(false);
    expect(matchesAgent(seed("s"), { ...NO_FILTER, flags: ["unconfirmed", "issues"] }, false)).toBe(true);
    expect(matchesAgent(a, { ...NO_FILTER, flags: ["differs"] }, true)).toBe(true);
  });

  it("toggles an item in a list", () => {
    expect(toggle(["a"], "b")).toEqual(["a", "b"]);
    expect(toggle(["a", "b"], "a")).toEqual(["b"]);
  });
});

describe("selectedItemId", () => {
  const list = items([own("alpha")], [repo("bare")], [plan("p1", { repo: { name: "alpha", url: "u", source: "s" } }), plan("p2")]);

  it("keeps a pick while the engine is where it was, and lets it lapse when the engine moves on", () => {
    const picked = { id: "repo:bare", at: "project" };
    expect(selectedItemId(picked, { level: "project" }, list)).toBe("repo:bare");
    expect(selectedItemId(picked, { level: "part", partId: "planning" }, list)).toBeNull();
  });

  it("follows the engine to the item that stands for the focused plan", () => {
    expect(selectedItemId(null, { level: "plan", slug: "p1" }, list)).toBe("agent:saaf-project/alpha");
    expect(selectedItemId(null, { level: "plan", slug: "p2" }, list)).toBe("plan:p2");
    expect(selectedItemId(null, { level: "plan", slug: "none" }, list)).toBeNull();
    expect(selectedItemId(null, { level: "project" }, list)).toBeNull();
  });

  it("names every focus", () => {
    expect([focusKey({ level: "project" }), focusKey({ level: "part", partId: "x" }), focusKey({ level: "plan", slug: "p" }), focusKey({ level: "annex" }), focusKey({ level: "annex", slug: "q" })]).toEqual(["project", "part/x", "plan/p", "annex/", "annex/q"]);
  });
});

describe("agentTags", () => {
  it("lists what can be said, the rare and actionable first and \"unconfirmed\" / \"seed\" last, so a card can show two", () => {
    expect(agentTags(seed("s"), true).map((t) => t.text)).toEqual(["differs", "2 checks", "seed"]);
    expect(agentTags(own("o", { confirmed: false, open_slots: 3 }), false).map((t) => t.text)).toEqual(["3 open", "unconfirmed"]);
    expect(agentTags(own("o", { confirmed: true }), false)).toEqual([]);
    expect(agentTags(ghost, false)).toEqual([{ text: "named as a dependency only", kind: "warn" }]);
  });
});

describe("pickItem and shownItem", () => {
  const list = items([own("alpha")], [repo("bare")], [plan("p1")]);

  it("selects an item at the overview, without moving the engine", () => {
    expect(pickItem("repo:bare", null, { level: "project" })).toEqual({ picked: { id: "repo:bare", at: "project" }, focus: null });
  });

  it("sends the engine back to the overview when a plan is open, so there is one selection only", () => {
    expect(pickItem("repo:bare", "agent:saaf-project/alpha", { level: "plan", slug: "p1" })).toEqual({ picked: { id: "repo:bare", at: "project" }, focus: { level: "project" } });
  });

  it("closes the selected item on a second click", () => {
    expect(pickItem("repo:bare", "repo:bare", { level: "project" })).toEqual({ picked: null, focus: null });
  });

  it("shows the clicked item in the panel while the engine is at the overview, and nothing when it has moved on", () => {
    const picked = { id: "repo:bare", at: "project" };
    expect(shownItem(picked, { level: "project" }, list)?.id).toBe("repo:bare");
    expect(shownItem(picked, { level: "plan", slug: "p1" }, list)).toBeUndefined();
    expect(shownItem(null, { level: "project" }, list)).toBeUndefined();
    expect(shownItem({ id: "repo:gone", at: "project" }, { level: "project" }, list)).toBeUndefined();
  });

  it("does not put an item the engine merely follows into the panel", () => {
    // a plan opened from elsewhere highlights its item, but the engine's own plan panel stays
    expect(selectedItemId(null, { level: "plan", slug: "p1" }, list)).toBeTruthy();
    expect(shownItem(null, { level: "plan", slug: "p1" }, list)).toBeUndefined();
  });
});
