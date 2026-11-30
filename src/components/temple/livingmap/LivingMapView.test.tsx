import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { withAnnexPart } from "../derive";
import type { Focus, ProgressData } from "../types";
import { LivingMapBoard } from "./LivingMapView";
import { mergeAgent, normaliseManifest, parseMapAgent } from "./normalise";
import type { LivingMapAgent, LivingMapPayload } from "./types";

const data = withAnnexPart(JSON.parse(readFileSync(resolve(process.cwd(), "data/progress.json"), "utf8")) as ProgressData);

// Synthetic agents. One agent is made to stand on the repo of a plan of the bundled data, chosen at run time.
const planned = data.plans.find((p) => p.repo)!;
const own = (slug: string, over: Record<string, unknown> = {}) => mergeAgent(`SAAF-Project/${slug}`, undefined, normaliseManifest({ name: slug, island: "planning", maturity: "building", confirmed: true, ...over }), "read");
const seed = mergeAgent("SAAF-Project/a-seed", parseMapAgent({ repo: "SAAF-Project/a-seed", name: "A Seed", island: "collection", maturity: "ready", source_kind: "seed", confirmed: false, warnings: ["no mandate block", "second check"] })!, null, "absent");
const ghost = mergeAgent("SAAF-Project/a-ghost", parseMapAgent({ repo: "SAAF-Project/a-ghost", status: "unmapped", warnings: ["x"] })!, null, "absent");
const linked = mergeAgent(`SAAF-Project/${planned.repo!.name}`, undefined, normaliseManifest({ name: "Linked Agent", island: "planning", maturity: "building" }), "read");

const payload = (agents: LivingMapAgent[], over: Partial<LivingMapPayload> = {}): LivingMapPayload => ({
  meta: { generated_at: "2026-11-29T22:19:42+00:00", islands: [], maturity_levels: [], summary: null },
  agents,
  source: "live",
  manifests_read: agents.length,
  manifests_unreadable: 0,
  ...over,
});

const render = (p: LivingMapPayload | null, loaded = true, focus: Focus = { level: "project" }) =>
  renderToStaticMarkup(<LivingMapBoard payload={p} loaded={loaded} data={data} focus={focus} onFocus={() => {}} />);
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");

describe("Living Map board", () => {
  it("says it is loading before the first answer, with no filters yet", () => {
    const html = render(null, false);
    expect(text(html)).toContain("Loading the Living Map…");
    expect(html).not.toContain("lm-filters");
  });

  it("says so when the data could not be loaded", () => {
    expect(text(render(null, true))).toContain("The Living Map data could not be loaded.");
  });

  it("shows a column per part, with the agents in it, and keeps an empty part visible", () => {
    const html = render(payload([own("alpha"), own("zeta"), seed]));
    const parts = data.parts.filter((p) => p.kind !== "annex");
    for (const part of parts) expect(html).toContain(`aria-label="${part.name.replace(/&/g, "&amp;")}"`);
    expect(text(html)).toContain("No agents here yet.");
    expect(html.indexOf(">alpha<")).toBeLessThan(html.indexOf(">zeta<")); // by name inside a column
    expect(text(html)).toContain("3 agents · 2 confirmed");
  });

  it("badges an unconfirmed seed, its failing checks, open slots and a difference", () => {
    const html = render(payload([own("slots", { open_slots: 3 }), seed]));
    expect(html).toContain(">seed<");
    expect(html).toContain("2 checks");
    expect(html).toContain("3 open");
    const stale = mergeAgent("SAAF-Project/stale", parseMapAgent({ repo: "SAAF-Project/stale", maturity: "ready", source_kind: "repo" })!, normaliseManifest({ name: "Stale", maturity: "building" }), "read");
    expect(render(payload([stale]))).toContain(">differs<");
  });

  it("counts an agent on a plan, marks it, and selects it when the engine is on that plan", () => {
    const html = render(payload([linked, own("other")]), true, { level: "plan", slug: planned.slug });
    expect(text(html)).toContain("1 on a plan");
    expect(html).toContain(">plan<");
    expect(html).toMatch(/<button class="lm-card" aria-pressed="true"[^>]*><span class="lm-name">Linked Agent/);
    expect(html).not.toContain("lm-detail"); // the side panel shows an agent that has a plan
  });

  it("puts a dependency ghost under Not yet mapped and leaves it out of the counts", () => {
    const html = render(payload([own("alpha"), ghost]));
    expect(text(html)).toContain("Not yet mapped");
    expect(html).toContain("data-ghost");
    expect(text(html)).toContain("1 agents");
  });

  it("explains a map that could not be read, an unavailable source and unreadable files", () => {
    expect(text(render(payload([own("alpha")], { source: "repos-only" })))).toContain("The public Living Map could not be read. Only agents with their own agent.yaml are shown.");
    expect(text(render(payload([], { source: "unavailable" })))).toContain("No Living Map data is available right now.");
    expect(text(render(payload([own("alpha")], { manifests_unreadable: 2 })))).toContain("2 agent.yaml could not be read; their public data is shown.");
  });

  it("says when the public map was built", () => {
    expect(text(render(payload([own("alpha")])))).toContain("The public map was built 29 Nov 2026, 22:19 UTC");
  });

  it("writes names from the files as text", () => {
    const html = render(payload([own("x", { name: "<img src=x onerror=alert(1)>" })]));
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img");
  });
});
