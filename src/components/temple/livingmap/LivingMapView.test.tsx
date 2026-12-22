import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { RepoStandards } from "../../../lib/repo-standards";
import { withAnnexPart } from "../derive";
import type { Focus, ProgressData } from "../types";
import type { Layers } from "./board";
import { buildItems, coverage, layerCounts } from "./items";
import { LivingMapBoard } from "./LivingMapView";
import { mergeAgent, normaliseManifest, parseMapAgent } from "./normalise";
import type { LivingMapAgent, LivingMapPayload } from "./types";

const data = withAnnexPart(JSON.parse(readFileSync(resolve(process.cwd(), "data/progress.json"), "utf8")) as ProgressData);

// Synthetic agents and repos. Two of them are put on the repos of plans of the bundled data, chosen at run time.
const [planA, planB] = data.plans.filter((p) => p.repo);
const own = (slug: string, over: Record<string, unknown> = {}) => mergeAgent(`SAAF-Project/${slug}`, undefined, normaliseManifest({ name: slug, island: "planning", maturity: "building", confirmed: true, ...over }), "read");
const seed = mergeAgent("SAAF-Project/a-seed", parseMapAgent({ repo: "SAAF-Project/a-seed", name: "A Seed", island: "collection", maturity: "ready", source_kind: "seed", confirmed: false, warnings: ["no mandate block", "second check"] })!, null, "absent");
const ghost = mergeAgent("SAAF-Project/a-ghost", parseMapAgent({ repo: "SAAF-Project/a-ghost", status: "unmapped", warnings: ["x"] })!, null, "absent");
const linked = mergeAgent(`SAAF-Project/${planA.repo!.name}`, undefined, normaliseManifest({ name: "Linked Agent", island: "planning", maturity: "building" }), "read");
const board = (name: string, yaml: boolean | null = false): RepoStandards => ({ name, url: `https://github.com/SAAF-Project/${name}`, private: false, pushed_at: "2026-11-29T10:00:00Z", checks: { "agent-yaml": yaml } });
const REPOS = [board("bare-one"), board("bare-two"), board(planB.repo!.name), board("not-an-agent-yet-template", true)];

const payload = (agents: LivingMapAgent[], over: Partial<LivingMapPayload> = {}): LivingMapPayload => ({
  meta: { generated_at: "2026-11-29T22:19:42+00:00", islands: [], maturity_levels: [], summary: null },
  agents, source: "live", manifests_read: agents.length, manifests_unreadable: 0, ...over,
});
const ON: Layers = { agents: true, repos: true, plans: true };

const render = (p: LivingMapPayload | null, opts: { repos?: RepoStandards[] | null; loaded?: boolean; focus?: Focus; layers?: Layers; onRetry?: () => void } = {}) =>
  renderToStaticMarkup(<LivingMapBoard payload={p} repos={opts.repos === undefined ? REPOS : opts.repos} loaded={opts.loaded ?? true} data={data} focus={opts.focus ?? { level: "project" }} onFocus={() => {}} initialLayers={opts.layers} onRetry={opts.onRetry} />);
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");
const column = (html: string, name: string) => html.split("<section").find((c) => c.includes(`aria-label="${name.replace(/&/g, "&amp;")}"`)) ?? "";
const partName = (id: string) => data.parts.find((p) => p.id === id)!.name;

describe("Living Map board", () => {
  it("says it is loading before the first answer, with no filters yet", () => {
    const html = render(null, { loaded: false, repos: null });
    expect(text(html)).toContain("Loading the agents…");
    expect(html).not.toContain("lm-filters");
  });

  it("says so when the data could not be loaded", () => {
    expect(text(render(null, { repos: null }))).toContain("The agent data could not be loaded.");
  });

  it("starts with the agents only, and counts every layer on its chip", () => {
    const agents = [own("alpha"), seed];
    const html = render(payload(agents));
    const chips = [...html.matchAll(/<button class="lm-chip lm-layer" aria-pressed="(true|false)"[^>]*>(\w+) <span class="lm-n">(\d+)/g)].map((m) => [m[2], m[1], Number(m[3])]);
    const counts = layerCounts(buildItems(agents, REPOS, data.plans, new Set(data.parts.map((p) => p.id))).items);
    expect(chips).toEqual([["Agents", "true", 2], ["Repos", "false", counts.repos], ["Plans", "false", counts.plans]]);
    expect(html).not.toContain('class="lm-row"');
    expect(counts.repos).toBeGreaterThan(0);
    expect(counts.plans).toBeGreaterThan(0);
  });

  it("says in an empty column what is switched off", () => {
    const html = render(payload([own("alpha", { island: "planning" })]));
    expect(text(column(html, partName("collection")))).toMatch(/No agent here yet\. Switched off: .*plan/);
  });

  it("shows repos and plans as one-line rows when their layers are on, in groups with a heading", () => {
    const html = render(payload([own("alpha")]), { layers: ON });
    expect(html.match(/data-kind="repo" aria-pressed/g)?.length).toBe(4); // bare-one, bare-two, the repo of a plan, and the one with an agent.yaml that is not used
    expect(html.match(/data-kind="plan" aria-pressed/g)?.length).toBeGreaterThan(10);
    expect(text(html)).toContain("Repos not shown as agents here ·"); // neutral: some of them do have an agent.yaml, the public map just does not list them
    expect(text(html)).toContain("Plans without an agent ·");
    expect(text(html)).toContain("no agent.yaml yet");
    expect(text(html)).toContain("no repo yet");
  });

  it("tells a repo with an unusable agent.yaml from one without, and puts a repo in the part of the plan on it", () => {
    const html = render(payload([own("alpha")]), { layers: ON });
    expect(html).toContain("not-an-agent-yet-template, repository, agent.yaml not usable");
    const part = partName(data.plans.find((p) => p.slug === planB.slug)!.part);
    expect(column(html, part)).toContain(`>${planB.repo!.name}<`);
    expect(column(html, "Not placed in a part yet")).toContain(">bare-one<");
  });

  it("shows a plan on an agent's repo as part of the agent, not as a row of its own", () => {
    const html = render(payload([linked]), { layers: ON });
    expect(html).not.toContain(`${planA.title}, plan,`);
  });

  it("links to the public Living Map, always, and opens it in a new tab", () => {
    for (const html of [render(payload([own("alpha")])), render(null, { repos: null })]) {
      expect(html).toContain('href="https://saaf-project.github.io/saaf-living-map/"');
      expect(html).toMatch(/href="https:\/\/saaf-project\.github\.io\/saaf-living-map\/"[^>]*target="_blank"[^>]*rel="noreferrer"/);
      expect(text(html)).toContain("Open the public Living Map ↗");
    }
  });

  it("with discovery off, labels a repo that has an agent.yaml but is not on the public map as such", () => {
    const off = text(render(payload([own("alpha")], { discovery: false }), { layers: ON }));
    expect(off).toContain("not on the public Living Map");
    expect(off).not.toContain("not on the public map");
    expect(off).not.toContain("agent.yaml not used");
    const on = text(render(payload([own("alpha")], { discovery: true }), { layers: ON }));
    expect(on).toContain("agent.yaml not usable");
    expect(off).toMatch(/Of the \d+ repos, \d+ (is shown as an agent|are shown as agents)\. The other \d+ (is|are) under Repos: /); // adds the repo numbers up
  });

  it("says that confirmed also covers a file without a confirmed line", () => {
    expect(text(render(payload([own("alpha")])))).toContain("or the file has no confirmed line; nothing here verifies that.");
  });

  it("opens with coverage as the headline: repos with an agent.yaml, plans with code, agents confirmed", () => {
    const agents = [own("alpha", { confirmed: true }), seed];
    const c = coverage(agents, REPOS, data.plans);
    const t = text(render(payload(agents)));
    expect(t).toContain(`${c.repos!.withAgentYaml} of ${c.repos!.total} repos have an agent.yaml`);
    expect(t).toContain(`${c.plans.withCode} of ${c.plans.total} plans have code`);
    expect(t).toContain("1 of 2 agents confirmed");
  });

  it("leaves the repo figure out and says so while the list of repos is not there", () => {
    const t = text(render(payload([own("alpha")]), { repos: null }));
    expect(t).not.toContain("repos have an agent.yaml");
    expect(t).toContain("The list of repos is not available right now.");
  });

  it("shows up to two tags on a card, the rare ones first, and counts the rest", () => {
    const two = render(payload([seed]));
    expect(two).toContain(">2 checks<");
    expect(two).toContain(">seed<"); // the tags are "2 checks" and "seed": both fit, so there is no count
    expect(two).not.toContain(">+1<");
    const many = render(payload([own("many", { confirmed: false, open_slots: 2 })]));
    const card = many.split('class="lm-card"')[1] ?? "";
    expect(card).toContain(">2 open<");
    expect(card).toContain(">unconfirmed<");
  });

  it("writes the maturity as a word on every card, and gives the card a full accessible name", () => {
    const html = render(payload([own("alpha", { maturity: "ready", confirmed: false })]), { layers: ON });
    expect(text(html)).toContain("Ready");
    expect(html).toContain('aria-label="alpha, agent, Ready, unconfirmed"');
    expect(html).toMatch(/class="lm-rname" title="[^"]+"/); // the clamped rows keep their full name for hover
  });

  it("labels a plan row \"plan\" in words, so it cannot be mistaken for an agent", () => {
    const html = render(payload([own("alpha")]), { layers: ON });
    expect(html).toContain('<span class="lm-kind">plan</span>');
  });

  it("has a strip that jumps to each part, with how much is in it, and every part can be jumped to", () => {
    const html = render(payload([own("alpha", { island: "planning" })]), { layers: ON });
    const strip = html.split('<nav class="lm-jump"')[1]?.split("</nav>")[0] ?? "";
    const columnsShown = html.match(/data-col="/g)?.length ?? 0;
    expect(columnsShown).toBeGreaterThan(3);
    expect(strip.match(/class="lm-jumpto"/g)?.length).toBe(columnsShown);
    expect(strip).toContain('title="Not placed in a part yet"');
  });

  it("explains the full-width band of items that have no part", () => {
    const html = render(payload([own("alpha")]), { layers: ON });
    expect(html).toContain('data-col="not-placed"');
    expect(text(html)).toContain("These have no part named in an agent.yaml or a plan yet.");
  });

  it("shows grey placeholders while the first answer is on its way, and no jump strip yet", () => {
    const html = render(null, { loaded: false, repos: null });
    expect(html).toContain("lm-skel");
    expect(html).toContain('aria-busy="true"');
    expect(html).not.toContain("lm-jump");
  });

  it("says once that nothing could be read, with a button to try again, instead of eight empty columns", () => {
    const html = render(null, { repos: null, onRetry: () => {} });
    expect(html).toContain('role="alert"');
    expect(text(html)).toContain("The agent data could not be loaded.");
    expect(text(html)).toContain("Try again");
    expect(html).not.toContain("data-col=");
    expect(render(null, { repos: null })).not.toContain("Try again"); // no way to ask again, no button
  });

  it("keeps the board when only the agent data failed but the list of repos is there", () => {
    const html = render(null, { layers: ON });
    expect(html).toContain('role="alert"');
    expect(html).toContain("data-col=");
  });

  it("highlights the item of the plan the engine is on, and never docks a detail under the board", () => {
    const html = render(payload([linked, own("other")]), { focus: { level: "plan", slug: planA.slug } });
    expect(html).toMatch(/<button class="lm-card" aria-pressed="true"[^>]*><span class="lm-name">Linked Agent/);
    expect(html).not.toContain("lm-detail");
  });

  it("puts a dependency the map only knows by name in the last column, as a solid muted card", () => {
    const html = render(payload([own("alpha"), ghost]));
    expect(column(html, "Not placed in a part yet")).toContain("named as a dependency only");
    expect(html).toContain("data-ghost");
  });

  it("explains a map that could not be read, an unavailable source and unreadable files", () => {
    expect(text(render(payload([own("alpha")], { source: "repos-only" })))).toContain("The public Living Map could not be read. Only agents with their own agent.yaml are shown.");
    expect(text(render(payload([], { source: "unavailable" }), { repos: null }))).toContain("No agent data is available right now.");
    expect(text(render(payload([own("alpha")], { manifests_unreadable: 2 })))).toContain("2 agent.yaml could not be read; their public data is shown.");
  });

  it("says when the public map was built", () => {
    expect(text(render(payload([own("alpha")])))).toContain("The public Living Map was last rebuilt 29 Nov 2026, 22:19 UTC");
  });

  it("writes names from the files as text", () => {
    const html = render(payload([own("x", { name: "<img src=x onerror=alert(1)>" })]));
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img");
  });
});
