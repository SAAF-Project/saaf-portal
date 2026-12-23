import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AgentSections, type AgentSectionsProps } from "./AgentSections";
import { mergeAgent, normaliseManifest, parseMapAgent } from "./normalise";

// Synthetic agents only.

const MANDATE = {
  purpose: "Do the example thing.",
  allowed_tools: ["read_input"],
  forbidden_actions: [{ action: "change_own_config", rationale: "Pull request only." }, "call_llm"],
  trusted_inputs: ["input_file"],
  human_approval_required_for: ["publishing"],
  evidence_policy: "cite_only_given_context",
  max_runtime_minutes: 15,
  sharing: "standard_is_shared_mandate_is_private",
};
const own = (over: Record<string, unknown> = {}) =>
  mergeAgent("SAAF-Project/alpha", parseMapAgent({ repo: "SAAF-Project/alpha", name: "Alpha", island: "planning", maturity: "building", description: "Alpha does one thing.", depends_on: ["SAAF-Project/beta", "SAAF-Project/missing"], warnings: [], has_mandate: true, confirmed: true, source_kind: "repo" })!, normaliseManifest({ name: "Alpha", island: "planning", maturity: "building", description: "Alpha does one thing.", depends_on: ["SAAF-Project/beta", "SAAF-Project/missing"], mandate: MANDATE, ...over }), "read");
const seed = mergeAgent("SAAF-Project/beta", parseMapAgent({ repo: "SAAF-Project/beta", name: "Beta", island: "collection", maturity: "ready", source_kind: "seed", confirmed: false, warnings: ["no mandate block"], has_mandate: false })!, null, "absent");

const render = (agent = own(), extra: Partial<AgentSectionsProps> = {}) =>
  renderToStaticMarkup(
    <AgentSections agent={agent} mapDate="2026-11-29T22:19:42+00:00" islandLabel={(id) => (id === "planning" ? "Planning" : String(id))} byRepo={new Map([["saaf-project/beta", seed]])} {...extra} />,
  );
const text = (html: string) =>
  html.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").replace(/\s+/g, " ").replace(/ ([,:])/g, "$1");
const sections = (html: string) => [...html.matchAll(/<details class="sec"( open="")?><summary><span class="sec-title">([^<]*)/g)].map((m) => ({ title: m[2], open: m[1] !== undefined }));

describe("AgentSections", () => {
  it("shows an agent with its own file: overview, status and mandate open, the rest folded", () => {
    const s = sections(render());
    expect(s.find((x) => x.title === "Overview")?.open).toBe(true);
    expect(s.find((x) => x.title === "Status")?.open).toBe(true);
    expect(s.find((x) => x.title === "Mandate")?.open).toBe(true);
    expect(s.find((x) => x.title === "Dependencies")?.open).toBe(false);
    expect(s.map((x) => x.title)).not.toContain("Differences");
  });

  it("shows the whole mandate, labelled as visible to signed-in members only, and says when the owners marked it private", () => {
    const t = text(render());
    for (const part of ["Do the example thing.", "read_input", "input_file", "publishing", "cite_only_given_context", "15 minutes", "change_own_config: Pull request only.", "call_llm (no rationale)"]) expect(t).toContain(part);
    expect(t).toContain("Visible to signed-in SAAF members only; it is not part of the public Living Map.");
    expect(t).toContain("The owners wrote sharing: standard_is_shared_mandate_is_private.");
    expect(t).toContain("passes every check");
  });

  it("does not claim the owners marked the mandate private when they did not", () => {
    expect(text(render(own({ mandate: { ...MANDATE, sharing: undefined } })))).not.toContain("The owners wrote sharing");
  });

  it("explains a seed: no file of its own, unconfirmed in the map, no mandate read", () => {
    const t = text(render(seed));
    expect(t).toContain("A seed drafted by the public Living Map");
    expect(t).toContain("Not confirmed.");
    expect(t).toContain("marked unconfirmed");
    expect(t).toContain("The mandate was not read.");
    expect(t).toContain("no valid mandate is declared");
    expect(t).toContain("no mandate block"); // the public map's own check
    expect(sections(render(seed)).find((x) => x.title === "Mandate")?.open).toBe(false);
  });

  it("says why a file was not used, without the file's text", () => {
    const bad = mergeAgent("SAAF-Project/alpha", parseMapAgent({ repo: "SAAF-Project/alpha", description: "Public text." })!, null, "invalid", "uses YAML aliases, which are not read");
    const t = text(render(bad));
    expect(t).toContain("The agent.yaml was not used: uses YAML aliases, which are not read.");
    expect(t).toContain("Public text.");
    const down = mergeAgent("SAAF-Project/alpha", parseMapAgent({ repo: "SAAF-Project/alpha" })!, null, "unreadable", "GitHub answered 500");
    expect(text(render(down))).toContain("could not be read (GitHub answered 500)");
  });

  it("says what the file says about confirmed", () => {
    expect(text(render(own({ confirmed: true })))).toContain("Confirmed. The owners say they have confirmed this agent's part and maturity in its agent.yaml. That is their own statement; nothing here verifies it.");
    expect(text(render(own({ confirmed: true })))).not.toContain("Confirmed. Confirmed.");
    expect(text(render(own({ confirmed: false })))).not.toContain("Not confirmed. Not confirmed.");
    expect(text(render(own({ confirmed: false })))).toContain("Not confirmed. The owners have not yet confirmed this agent's part and maturity in its agent.yaml.");
    expect(text(render(own({ confirmed: undefined })))).toContain("has no confirmed line; the public Living Map counts a repo's own file as confirmed");
  });

  it("lists where the public map and the file differ, and where the plan and the file differ", () => {
    const stale = mergeAgent("SAAF-Project/alpha", parseMapAgent({ repo: "SAAF-Project/alpha", maturity: "ready", confirmed: false, source_kind: "repo" })!, normaliseManifest({ name: "Alpha", maturity: "building", confirmed: true }), "read");
    const html = render(stale, { mismatches: [{ field: "island", agent: "planning", plan: "monitoring", planProposed: true }] });
    const t = text(html);
    expect(sections(html).find((x) => x.title === "Differences")?.open).toBe(true);
    expect(t).toContain("maturity: the map says “ready”, the file says “building”.");
    expect(t).toContain("confirmed: the map says “false”, the file says “true”.");
    expect(t).toContain("Part: agent.yaml says “planning”, the plan says “monitoring” (its part is only a proposal).");
  });

  it("offers to open the plan when one is linked, and says so when none is", () => {
    const linked = render(own(), { plan: { slug: "p1", title: "Plan one", stage_key: "ready", primary: true }, onOpenPlan: () => {} });
    expect(text(linked)).toContain("The plan's own repo: Plan one");
    expect(linked).toContain("open the plan");
    const lonely = text(render(own({ plan: "p9" })));
    expect(lonely).toContain("No plan names this repo, but the file says plan: p9.");
  });

  it("links a dependency that is on the map and says so for one that is not", () => {
    const html = render(own(), { onOpenAgent: () => {} });
    expect(html).toContain(">Beta</button>");
    expect(text(html)).toContain("missing (not on the map)");
  });

  it("shows owners and plan, but nothing the allowlist does not name", () => {
    const t = text(render(own({ owners: ["someone"], owner_email: "someone@example.invalid", future_field: { a: 1 } })));
    expect(t).toContain("More from agent.yaml");
    expect(t).toContain("someone");
    expect(t).not.toMatch(/future_field|owner_email|example\.invalid|Other keys/);
  });

  it("says when the file has no mandate block", () => {
    expect(text(render(own({ mandate: undefined })))).toContain("The agent.yaml has no mandate block.");
  });

  it("writes text from the file as text, never as markup", () => {
    const html = render(own({ description: "<script>alert(1)</script>", mandate: { ...MANDATE, purpose: "<img src=x onerror=alert(1)>" } }));
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;script&gt;");
  });
});
