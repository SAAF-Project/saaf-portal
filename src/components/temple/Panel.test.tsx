import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { withAnnexPart } from "./derive";
import { Panel } from "./Panel";
import { mergeAgent, normaliseManifest } from "./livingmap/normalise";
import { livingForPanel } from "./livingmap/panel";
import type { LivingMapAgent, LivingMapPayload } from "./livingmap/types";
import { BUNDLED_RELATIONS, cleanRelations } from "./relations";
import type { Focus, ProgressData } from "./types";

const data = withAnnexPart(JSON.parse(readFileSync(resolve(process.cwd(), "data/progress.json"), "utf8")) as ProgressData);
const render = (focus: Focus) => renderToStaticMarkup(<Panel data={data} focus={focus} matches={() => true} filtersActive={false} onFocus={() => {}} title="The SAAF Temple" onInfo={() => {}} onHide={() => {}} />);
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const sections = (html: string) => [...html.matchAll(/<details class="sec"( open="")?><summary><span class="sec-title">([^<]*)/g)].map((m) => ({ title: m[2], open: m[1] !== undefined }));

describe("side panel", () => {
  it("names the overview The SAAF Temple and keeps the minor blocks folded", () => {
    const html = render({ level: "project" });
    expect(text(html)).toContain("The SAAF Temple");
    const s = sections(html);
    expect(s.find((x) => x.title === "Stages")?.open).toBe(true);
    expect(s.find((x) => x.title === "Where the work sits")?.open).toBe(true);
    expect(s.find((x) => x.title === "Types")?.open).toBe(false);
    expect(s.find((x) => x.title === "Phases")?.open).toBe(false);
  });

  it("shows the list of plans at a part, with a way back up", () => {
    const html = render({ level: "part", partId: "planning" });
    expect(text(html)).toContain("← The SAAF Temple");
    expect(sections(html).find((x) => x.title === "Plans")?.open).toBe(true);
    expect(html.match(/class="row"/g)?.length).toBe(data.parts.find((p) => p.id === "planning")!.plan_count);
  });

  it("shows only that plan when one is selected: no list, no stage mix, no project figures", () => {
    const plan = data.plans.find((p) => p.part === "planning" && p.alerts.length > 0)!;
    const html = render({ level: "plan", slug: plan.slug });
    expect(html).not.toContain('class="row"');
    expect(sections(html).map((x) => x.title)).not.toContain("Stages");
    expect(sections(html).map((x) => x.title)).not.toContain("Plans");
    expect(text(html)).toContain("← Planning");
    expect(html.match(/class="phase-pill"/g)).toHaveLength(4);
    expect(sections(html).find((x) => x.title === "Alerts")?.open).toBe(true);
    expect(sections(html).find((x) => x.title === "Placement")?.open).toBe(false);
  });

  it("says so, in one line, when a plan has no alerts", () => {
    const plan = data.plans.find((p) => p.alerts.length === 0);
    if (!plan) return;
    const html = render({ level: "plan", slug: plan.slug });
    expect(text(html)).toContain("No alerts");
    expect(sections(html).map((x) => x.title)).not.toContain("Alerts");
  });

  it("shows only the chosen repo in the annex, and the whole list otherwise", () => {
    const list = render({ level: "annex" });
    expect(list.match(/class="row"/g)).toHaveLength(data.annex.items.length);
    const item = data.annex.items[0];
    const one = render({ level: "annex", slug: item.plan });
    expect(one).not.toContain('class="row"');
    expect(text(one)).toContain("← Repo Annex");
    expect(sections(one).find((x) => x.title === "Repositories")?.open).toBe(true);
  });

  it("lists a plan's inputs and outputs, marks AI suggestions, and says so when there are none", () => {
    const { edges } = cleanRelations(BUNDLED_RELATIONS.relations, data.plans);
    const withIo = (focus: Focus, open = false) => renderToStaticMarkup(<Panel data={data} focus={focus} matches={() => true} filtersActive={false} onFocus={() => {}} title="t" onInfo={() => {}} onHide={() => {}} relations={edges} relationsOpen={open} />);
    const hub = edges.reduce((m, e) => m.set(e.to, (m.get(e.to) ?? 0) + 1), new Map<string, number>());
    const [slug, ins] = [...hub].sort((a, b) => b[1] - a[1])[0];
    const html = withIo({ level: "plan", slug }, true);
    const sec = sections(html).find((x) => x.title === "Inputs and outputs")!;
    expect(sec.open).toBe(true);
    expect(text(html)).toContain(`${ins} in`);
    expect(html.match(/class="row io-row"/g)!.length).toBe(edges.filter((e) => e.from === slug || e.to === slug).length);
    expect(text(html)).toContain("AI-suggested from the plan text");
    const loose = data.plans.find((p) => !edges.some((e) => e.from === p.slug || e.to === p.slug))!;
    expect(text(withIo({ level: "plan", slug: loose.slug }))).toContain("No documented inputs or outputs");
    expect(sections(withIo({ level: "plan", slug: loose.slug })).find((x) => x.title === "Inputs and outputs")?.open).toBe(false);
    // without relation data the section is not there at all
    expect(sections(render({ level: "plan", slug })).map((x) => x.title)).not.toContain("Inputs and outputs");
  });

  it("keeps the alert counts as plain labels unless the host wants them clickable", () => {
    const html = render({ level: "project" });
    expect(html).not.toContain("chip-btn");
  });

  it("makes the alert counts buttons that filter, and marks the active ones", () => {
    const id = data.alert_catalog.find((a) => data.plans.some((p) => p.alerts.some((x) => x.id === a.id)))!.id;
    const html = renderToStaticMarkup(<Panel data={data} focus={{ level: "project" }} matches={() => true} filtersActive={false} onFocus={() => {}} title="The SAAF Temple" onInfo={() => {}} onHide={() => {}} activeAlerts={[id]} onToggleAlert={() => {}} />);
    expect(html.match(/class="chip chip-btn/g)!.length).toBeGreaterThan(0);
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(1);
    expect(html).toContain("chip chip-btn on");
  });
});

describe("agent.yaml in the panel of a plan", () => {
  // Synthetic agents, put on the repos of plans of the bundled data at run time.
  const withRepo = data.plans.find((p) => p.repo && p.repo_alternatives.length > 0) ?? data.plans.find((p) => p.repo)!;
  const agentOn = (repoName: string, name: string, over: Record<string, unknown> = {}) =>
    mergeAgent(`SAAF-Project/${repoName}`, undefined, normaliseManifest({ name, island: "planning", maturity: "building", mandate: { purpose: "Synthetic purpose.", allowed_tools: ["read"], forbidden_actions: ["change_own_config"], trusted_inputs: ["x"], human_approval_required_for: ["y"], evidence_policy: "cite", sharing: "standard_is_shared_mandate_is_private" }, ...over }), "read");
  const payloadOf = (agents: LivingMapAgent[]): LivingMapPayload => ({ meta: { generated_at: "2026-11-29T22:19:42+00:00", islands: [], maturity_levels: [], summary: null }, agents, source: "live", manifests_read: agents.length, manifests_unreadable: 0 });
  const renderWith = (agents: LivingMapAgent[], slug = withRepo.slug) =>
    renderToStaticMarkup(<Panel data={data} focus={{ level: "plan", slug }} matches={() => true} filtersActive={false} onFocus={() => {}} title="The SAAF Temple" onInfo={() => {}} onHide={() => {}} living={livingForPanel(data, payloadOf(agents))} />);

  it("is exactly as before when there is no Living Map data", () => {
    const html = render({ level: "plan", slug: withRepo.slug });
    expect(html).not.toContain("lm-plan-agent");
    expect(text(html)).not.toContain("agent.yaml");
  });

  it("is as before for a plan whose repo is not an agent", () => {
    const html = renderWith([agentOn("an-unrelated-repo", "Unrelated")]);
    expect(html).not.toContain("lm-plan-agent");
  });

  it("adds the agent.yaml sections to the plan of an agent, without a plan section, with the mandate for signed-in members", () => {
    const html = renderWith([agentOn(withRepo.repo!.name, "Linked Agent")]);
    expect(html).toContain("lm-plan-agent");
    expect(text(html)).toContain("agent.yaml");
    const titles = sections(html).map((s) => s.title);
    for (const wanted of ["Overview", "Status", "Dependencies", "Mandate"]) expect(titles).toContain(wanted);
    expect(titles.filter((t) => t === "Plan")).toEqual([]); // the reader is already on the plan
    expect(text(html)).toContain("Synthetic purpose.");
    expect(text(html)).toContain("Visible to signed-in SAAF members only");
    // it sits with the repository, before the placement
    expect(html.indexOf("lm-plan-agent")).toBeLessThan(html.indexOf('<span class="sec-title">Placement'));
  });

  it("names each agent when a plan has more than one", () => {
    if (withRepo.repo_alternatives.length === 0) return; // the bundled data has no plan with an alternative repo
    const html = renderWith([agentOn(withRepo.repo!.name, "Main Agent"), agentOn(withRepo.repo_alternatives[0].name, "Copy Agent")]);
    expect(text(html)).toContain("agent.yaml · Main Agent");
    expect(text(html)).toContain("agent.yaml · Copy Agent");
  });
});

describe("panel content a view hands over", () => {
  const override = { key: "repo:x", kicker: "Repository without an agent.yaml", title: "Own item of a view", sub: "private repo", body: <p className="own-body">What the view shows.</p>, onClose: () => {} };
  const renderOverride = (focus: Focus) =>
    renderToStaticMarkup(<Panel data={data} focus={focus} matches={() => true} filtersActive={false} onFocus={() => {}} title="The SAAF Temple" onInfo={() => {}} onHide={() => {}} override={override} />);

  it("replaces the panel of the focus, with the same header and Hide button", () => {
    for (const focus of [{ level: "project" }, { level: "part", partId: "planning" }] as Focus[]) {
      const html = renderOverride(focus);
      expect(text(html)).toContain("Repository without an agent.yaml");
      expect(text(html)).toContain("Own item of a view");
      expect(text(html)).toContain("private repo");
      expect(html).toContain('class="own-body"');
      expect(html).toContain('class="hide"');
      expect(html).toContain('data-tour="panel"');
      expect(html).not.toContain("average progress over"); // not the project overview
      expect(html).not.toContain('class="row"'); // not the list of plans
    }
  });

  it("is not used when the view hands over nothing", () => {
    expect(render({ level: "project" })).toContain("average progress over");
  });
});
