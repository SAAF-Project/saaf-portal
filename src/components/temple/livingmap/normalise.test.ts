import { describe, expect, it } from "vitest";
import { boundedValue, isLivingMap, isPlaceholderManifest, linkUsedBy, mergeAgent, normaliseManifest, parseMapAgent, parseMapMeta } from "./normalise";

// All data here is synthetic.

const MANIFEST = {
  name: "Example Agent",
  repo: "SAAF-Project/example-agent",
  island: "planning",
  maturity: "building",
  category: "Risk & Controls",
  language: "Python",
  description: "Does one example thing.",
  tags: ["RCM", "GIAS"],
  depends_on: ["SAAF-Project/other-agent"],
  open_slots: 2,
  confirmed: true,
  plan: "example-plan",
  owners: ["someone"],
  review: { verdict: "reviewed" },
  mandate: {
    purpose: "Do the example thing.",
    allowed_tools: ["read_input", "write_output"],
    forbidden_actions: [{ action: "change_own_config", rationale: "Goes through a pull request." }, "call_llm"],
    trusted_inputs: ["input_file"],
    human_approval_required_for: ["publishing"],
    evidence_policy: "cite_only_given_context",
    max_runtime_minutes: 15,
    sharing: "standard_is_shared_mandate_is_private",
  },
  something_new: { nested: [1, 2, 3] },
};

describe("normaliseManifest", () => {
  it("keeps every field of a complete agent.yaml, including the mandate and the keys it does not know", () => {
    const m = normaliseManifest(MANIFEST)!;
    expect(m).toMatchObject({ name: "Example Agent", island: "planning", maturity: "building", open_slots: 2, confirmed: true, plan: "example-plan", owners: ["someone"] });
    expect(m.mandate).toEqual({
      purpose: "Do the example thing.",
      allowed_tools: ["read_input", "write_output"],
      forbidden_actions: [{ action: "change_own_config", rationale: "Goes through a pull request." }, { action: "call_llm", rationale: null }],
      trusted_inputs: ["input_file"],
      human_approval_required_for: ["publishing"],
      evidence_policy: "cite_only_given_context",
      max_runtime_minutes: 15,
      sharing: "standard_is_shared_mandate_is_private",
    });
    expect("other" in m).toBe(false);
    expect(m.review).toEqual({ verdict: "reviewed" });
  });

  it.each([null, undefined, [], "text", 3, true])("is null for something that is not a mapping: %s", (raw) => {
    expect(normaliseManifest(raw)).toBeNull();
  });

  it("never throws and drops what has the wrong type", () => {
    const m = normaliseManifest({ name: ["a"], island: {}, open_slots: "3", confirmed: "yes", mandate: "text", tags: { a: 1 }, depends_on: 5 })!;
    expect(m.name).toBeUndefined();
    expect(m.island).toBeUndefined();
    expect(m.open_slots).toBeUndefined();
    expect(m.confirmed).toBeUndefined();
    expect(m.mandate).toBeUndefined();
    expect(m.tags).toEqual([]);
    expect(m.depends_on).toEqual(["5"]); // a lone scalar is a list of one, as in a hand-written file
  });

  it("tells a missing confirmed line from confirmed: false", () => {
    expect(normaliseManifest({ name: "A" })!.confirmed).toBeUndefined();
    expect(normaliseManifest({ confirmed: false })!.confirmed).toBe(false);
  });

  it("keeps a mandate that is partly empty, with empty lists rather than missing ones", () => {
    const m = normaliseManifest({ mandate: { purpose: "x" } })!;
    expect(m.mandate).toMatchObject({ purpose: "x", allowed_tools: [], forbidden_actions: [], trusted_inputs: [], human_approval_required_for: [] });
  });

  it("drops every key outside the allowlist, whatever it holds", () => {
    const m = normaliseManifest({ name: "A", owner_email: "someone@example.invalid", internal_notes: { text: "private" }, something_new: [1, 2] })!;
    expect(m.name).toBe("A");
    expect(Object.keys(m)).not.toContain("owner_email");
    expect(JSON.stringify(m)).not.toMatch(/example\.invalid|private|something_new/);
  });

  it("keeps the published review block bounded, plain JSON", () => {
    const deep = { a: { b: { c: { d: { e: { f: "too deep" } } } } } };
    const many = Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`k${i}`, i]));
    const m = normaliseManifest({ review: { deep, long: "x".repeat(5000), many, when: new Date(0) } })!;
    const r = m.review as Record<string, unknown>;
    expect(JSON.stringify(r.deep)).toContain("[nested too deep]");
    expect((r.long as string).length).toBeLessThan(2100);
    expect(Object.keys(r.many as object).length).toBe(50);
    expect(r.when).toBe("1970-01-01T00:00:00.000Z"); // an unquoted YAML date arrives as a Date; it is kept as text
  });
});

describe("boundedValue", () => {
  it("bounds lists and long texts", () => {
    expect((boundedValue(Array.from({ length: 100 }, (_, i) => i)) as number[]).length).toBe(50);
    expect((boundedValue("y".repeat(3000)) as string).endsWith("…")).toBe(true);
  });
});

describe("isPlaceholderManifest", () => {
  it("recognises the template's placeholders and leaves a real agent alone", () => {
    expect(isPlaceholderManifest(normaliseManifest({ name: "[Agent name]", repo: "SAAF-Project/[repo-name]", description: "[One sentence.]" })!)).toBe(true);
    expect(isPlaceholderManifest(normaliseManifest({ name: "Real", mandate: { purpose: "[One sentence. What the agent exists to do.]" } })!)).toBe(true);
    expect(isPlaceholderManifest(normaliseManifest(MANIFEST)!)).toBe(false);
  });
});

describe("map.json", () => {
  it("accepts schema version 1 with an agents list, and nothing else", () => {
    expect(isLivingMap({ schema_version: 1, agents: [] })).toBe(true);
    expect(isLivingMap({ schema_version: 2, agents: [] })).toBe(false);
    expect(isLivingMap({ schema_version: 1 })).toBe(false);
    expect(isLivingMap(null)).toBe(false);
  });

  it("parses an agent entry and drops fields it does not know", () => {
    const a = parseMapAgent({ repo: "SAAF-Project/x", name: "X", island: "planning", maturity: "ready", warnings: ["no mandate block"], has_mandate: false, confirmed: false, mandate: { purpose: "must never be here" }, secret: 1 })!;
    expect(a).toMatchObject({ repo: "SAAF-Project/x", warnings: ["no mandate block"], has_mandate: false, confirmed: false });
    expect(JSON.stringify(a)).not.toContain("must never be here");
    expect(parseMapAgent({ name: "no repo" })).toBeNull();
  });

  it("parses the islands, maturity levels and date of the map", () => {
    const meta = parseMapMeta({ generated_at: "2026-11-29T22:19:42+00:00", islands: [{ id: "planning", label: "Planning" }, { id: 3 }], maturity_levels: [{ key: "building", label: "Building" }], summary: { agents: 22 } });
    expect(meta.generated_at).toBe("2026-11-29T22:19:42+00:00");
    expect(meta.islands).toEqual([{ id: "planning", label: "Planning" }]);
    expect(meta.maturity_levels).toEqual([{ key: "building", label: "Building" }]);
    expect(meta.summary).toEqual({ agents: 22 });
  });
});

describe("mergeAgent", () => {
  const stale = parseMapAgent({ repo: "SAAF-Project/example-agent", name: "Example Agent", island: "planning", maturity: "building", description: "Old description.", confirmed: false, source_kind: "repo", status: "mapped", warnings: [], has_mandate: true, depends_on: [] })!;

  it("lets the live file win and records where the stale map disagrees (the Fieldwork case)", () => {
    const live = normaliseManifest({ ...MANIFEST, depends_on: [] })!;
    const agent = mergeAgent("SAAF-Project/example-agent", stale, live, "read");
    expect(agent.description).toBe("Does one example thing.");
    expect(agent.confirmed).toBe(true);
    expect(agent.differences.map((d) => d.field).sort()).toEqual(["confirmed", "description"]);
    expect(agent.differences.find((d) => d.field === "confirmed")).toEqual({ field: "confirmed", map: "false", live: "true" });
    expect(agent.manifest?.mandate?.purpose).toBe("Do the example thing.");
  });

  it("follows the Living Map's rule for confirmed", () => {
    const own = (confirmed: unknown) => mergeAgent("SAAF-Project/x", undefined, normaliseManifest({ name: "X", confirmed }), "read").confirmed;
    expect(own(undefined)).toBe(true); // a repo's own file counts as confirmed
    expect(own(false)).toBe(false); // unless the owners say otherwise
    expect(own("yes")).toBe(true); // a non-boolean is ignored, as the Living Map does (it only adds a warning)
    const seed = parseMapAgent({ repo: "SAAF-Project/seed", source_kind: "seed", confirmed: false })!;
    expect(mergeAgent("SAAF-Project/seed", seed, null, "absent").confirmed).toBe(false);
  });

  it("falls back to the public data when the file was not read, and says why", () => {
    const agent = mergeAgent("SAAF-Project/example-agent", stale, null, "unreadable", "GitHub did not answer");
    expect(agent).toMatchObject({ description: "Old description.", confirmed: false, manifest: null, manifest_status: "unreadable", manifest_note: "GitHub did not answer", source_kind: "repo", differences: [] });
  });

  it("does not use a file that is not valid, even when it came back", () => {
    const agent = mergeAgent("SAAF-Project/example-agent", stale, normaliseManifest(MANIFEST), "invalid", "placeholder");
    expect(agent.manifest).toBeNull();
    expect(agent.description).toBe("Old description.");
  });

  it("describes an agent that is only in its repo, not yet on the map", () => {
    const agent = mergeAgent("SAAF-Project/new-agent", undefined, normaliseManifest({ name: "New", island: "reporting", maturity: "building" }), "read");
    expect(agent).toMatchObject({ source_kind: "repo", status: "mapped", has_mandate: null, island: "reporting", warnings: [], differences: [] });
  });

  it("records a repo claimed inside the file that is not the repo it was read from", () => {
    const agent = mergeAgent("SAAF-Project/real", undefined, normaliseManifest({ name: "X", repo: "SAAF-Project/other" }), "read");
    expect(agent.differences).toEqual([]); // no map entry to compare with
    const withMap = mergeAgent("SAAF-Project/real", parseMapAgent({ repo: "SAAF-Project/real" })!, normaliseManifest({ name: "X", repo: "SAAF-Project/other" }), "read");
    expect(withMap.differences).toEqual([{ field: "repo", map: "SAAF-Project/real", live: "SAAF-Project/other" }]);
  });

  it("names an agent after its repo when nothing says otherwise", () => {
    expect(mergeAgent("SAAF-Project/bare", undefined, null, "absent").name).toBe("bare");
  });
});

describe("linkUsedBy", () => {
  it("works used_by out of the merged depends_on, ignoring case", () => {
    const a = mergeAgent("SAAF-Project/a", undefined, normaliseManifest({ name: "A", depends_on: ["saaf-project/b"] }), "read");
    const b = mergeAgent("SAAF-Project/b", undefined, normaliseManifest({ name: "B" }), "read");
    const linked = linkUsedBy([a, b]);
    expect(linked.find((x) => x.repo === "SAAF-Project/b")!.used_by).toEqual(["SAAF-Project/a"]);
    expect(linked.find((x) => x.repo === "SAAF-Project/a")!.used_by).toEqual([]);
  });
});
