import { describe, expect, it } from "vitest";
import { columnsFor, focusKey, matchesAgent, NO_FILTER, selectedAgent, summarise, toggle, isFiltering } from "./board";
import { mergeAgent, normaliseManifest, parseMapAgent } from "./normalise";
import type { LivingMapAgent } from "./types";

// Synthetic data only.

const PARTS = [
  { id: "planning", name: "Planning", kind: "pillar" as const, position: 2 },
  { id: "foundation", name: "Shared Infrastructure", kind: "foundation" as const, position: 1 },
  { id: "annex", name: "Repo Annex", kind: "annex" as const, position: 9 },
];
const own = (slug: string, over: Record<string, unknown> = {}) => mergeAgent(`SAAF-Project/${slug}`, undefined, normaliseManifest({ name: slug, island: "planning", maturity: "building", ...over }), "read");
const seed = (slug: string, over: Record<string, unknown> = {}) => mergeAgent(`SAAF-Project/${slug}`, parseMapAgent({ repo: `SAAF-Project/${slug}`, name: slug, island: "planning", maturity: "ready", source_kind: "seed", confirmed: false, warnings: ["no mandate block"], ...over })!, null, "absent");
const ghost = mergeAgent("SAAF-Project/ghost", parseMapAgent({ repo: "SAAF-Project/ghost", status: "unmapped", warnings: ["referenced as a dependency but not in repos.txt"] })!, null, "absent");

describe("columnsFor", () => {
  it("makes a column per part in the order of the project, keeps an empty part, and sorts agents by name", () => {
    const cols = columnsFor([own("zeta"), own("alpha"), own("gamma", { island: "foundation" })], PARTS);
    expect(cols.map((c) => c.id)).toEqual(["foundation", "planning"]); // the annex is not a column; position decides the order
    expect(cols[1].agents.map((a) => a.name)).toEqual(["alpha", "zeta"]);
    expect(columnsFor([], PARTS).map((c) => c.id)).toEqual(["foundation", "planning"]); // a gap is still shown
  });

  it("puts an agent with an unknown or missing part under Other, and a dependency ghost under Not yet mapped", () => {
    const cols = columnsFor([own("a", { island: "somewhere" }), own("b", { island: undefined }), ghost], PARTS);
    expect(cols.find((c) => c.id === "other")?.agents.map((a) => a.name)).toEqual(["a", "b"]);
    expect(cols.find((c) => c.id === "not-mapped")?.agents.map((a) => a.repo)).toEqual(["SAAF-Project/ghost"]);
    expect(columnsFor([own("a")], PARTS).map((c) => c.id)).not.toContain("other");
  });
});

describe("matchesAgent", () => {
  const a = own("alpha", { description: "Builds a risk matrix", tags: ["RCM"], category: "Risk", language: "Python", open_slots: 2, confirmed: true });

  it("keeps everything without a filter", () => {
    expect(matchesAgent(a, NO_FILTER, false)).toBe(true);
    expect(isFiltering(NO_FILTER)).toBe(false);
  });

  it("searches name, repo, description, tags, category and language, ignoring case", () => {
    for (const word of ["ALPHA", "saaf-project/", "risk matrix", "rcm", "python", "planning"]) expect(matchesAgent(a, { ...NO_FILTER, text: word }, false), word).toBe(true);
    expect(matchesAgent(a, { ...NO_FILTER, text: "nothing like this" }, false)).toBe(false);
  });

  it("filters on maturity", () => {
    expect(matchesAgent(a, { ...NO_FILTER, maturity: ["building", "ready"] }, false)).toBe(true);
    expect(matchesAgent(a, { ...NO_FILTER, maturity: ["tested"] }, false)).toBe(false);
  });

  it("needs every chosen flag to hold", () => {
    expect(matchesAgent(a, { ...NO_FILTER, flags: ["slots"] }, false)).toBe(true);
    expect(matchesAgent(a, { ...NO_FILTER, flags: ["unconfirmed"] }, false)).toBe(false);
    expect(matchesAgent(seed("s"), { ...NO_FILTER, flags: ["unconfirmed", "issues"] }, false)).toBe(true);
    expect(matchesAgent(a, { ...NO_FILTER, flags: ["slots", "issues"] }, false)).toBe(false);
  });

  it("counts a mismatch with the plan as a difference", () => {
    expect(matchesAgent(a, { ...NO_FILTER, flags: ["differs"] }, false)).toBe(false);
    expect(matchesAgent(a, { ...NO_FILTER, flags: ["differs"] }, true)).toBe(true);
  });

  it("toggles an item in a list", () => {
    expect(toggle(["a"], "b")).toEqual(["a", "b"]);
    expect(toggle(["a", "b"], "a")).toEqual(["b"]);
  });
});

describe("selectedAgent", () => {
  const agentsOf = new Map<string, LivingMapAgent[]>([["p1", [own("alpha")]]]);

  it("keeps a pick while the engine is where it was, and lets it lapse when the engine moves on", () => {
    const picked = { repo: "SAAF-Project/Beta", at: "project" };
    expect(selectedAgent(picked, { level: "project" }, agentsOf)).toBe("saaf-project/beta");
    expect(selectedAgent(picked, { level: "part", partId: "planning" }, agentsOf)).toBeNull();
  });

  it("follows the engine to the agent of the focused plan", () => {
    expect(selectedAgent(null, { level: "plan", slug: "p1" }, agentsOf)).toBe("saaf-project/alpha");
    expect(selectedAgent(null, { level: "plan", slug: "none" }, agentsOf)).toBeNull();
    expect(selectedAgent(null, { level: "project" }, agentsOf)).toBeNull();
  });

  it("names every focus", () => {
    expect([focusKey({ level: "project" }), focusKey({ level: "part", partId: "x" }), focusKey({ level: "plan", slug: "p" }), focusKey({ level: "annex" }), focusKey({ level: "annex", slug: "q" })]).toEqual(["project", "part/x", "plan/p", "annex/", "annex/q"]);
  });
});

describe("summarise", () => {
  it("counts agents, confirmed ones and those whose checks fail, leaving the dependency ghosts out", () => {
    expect(summarise([own("a", { confirmed: true }), seed("s"), ghost], 1)).toEqual({ agents: 2, confirmed: 1, onPlan: 1, checksFailing: 1 });
  });
});
