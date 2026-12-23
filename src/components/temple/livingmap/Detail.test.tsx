import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { RepoStandards } from "../../../lib/repo-standards";
import { panelContentFor, type DetailContext } from "./Detail";
import { tally } from "../standards/standards";
import { buildItems, type BoardItem, type ItemPlan } from "./items";
import { mergeAgent, normaliseManifest, parseMapAgent } from "./normalise";

// Synthetic data only.

const PARTS = new Set(["planning"]);
const agent = mergeAgent("SAAF-Project/alpha", undefined, normaliseManifest({ name: "Alpha", island: "planning", maturity: "building", mandate: { purpose: "Synthetic purpose." } }), "read");
const ghost = mergeAgent("SAAF-Project/ghost", parseMapAgent({ repo: "SAAF-Project/ghost", status: "unmapped" })!, null, "absent");
const plan = (slug: string, over: Partial<ItemPlan> = {}): ItemPlan => ({
  slug, title: `Plan ${slug}`, stage: 2, stage_key: "building", part: "planning", track_source: "workstreams", repo: null, repo_alternatives: [],
  kind: "workflow", repo_status: "missing", problem_summary: "Samples audit evidence.", session: "hackathon-x", status: "Draft", ...over,
});
const board = (name: string, yaml: boolean | null, extra: Partial<RepoStandards> = {}): RepoStandards => ({ name, url: `https://github.com/SAAF-Project/${name}`, private: true, pushed_at: "2026-11-29T10:00:00Z", default_branch: "main", checks: { "agent-yaml": yaml, readme: true, license: true, tests: false }, ...extra });

const items = (plans: ItemPlan[] = []) => buildItems([agent, ghost], [board("bare", false), board("template", true), board("unchecked", null), board("planned", false)], plans, PARTS).items;
const find = (list: BoardItem[], id: string) => list.find((i) => i.id === id)!;
const ctx = (over: Partial<DetailContext> = {}): DetailContext => ({ mapDate: "2026-11-29T22:19:42+00:00", islandLabel: (id) => String(id), byRepo: new Map(), openPlan: () => {}, openAgent: () => {}, close: () => {}, ...over });
const body = (item: BoardItem, c = ctx()) => renderToStaticMarkup(<>{panelContentFor(item, c).body}</>);
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");

describe("panel content", () => {
  it("shows an agent with its agent.yaml sections, and says what kind of thing it is", () => {
    const c = panelContentFor(find(items(), "agent:saaf-project/alpha"), ctx());
    expect(c).toMatchObject({ key: "agent:saaf-project/alpha", kicker: "Agent", title: "Alpha", sub: "SAAF-Project/alpha" });
    expect(text(body(find(items(), "agent:saaf-project/alpha")))).toContain("Synthetic purpose.");
  });

  it("calls a dependency the map only knows by name by that", () => {
    expect(panelContentFor(find(items(), "agent:saaf-project/ghost"), ctx()).kicker).toBe("Named as a dependency only");
  });

  it("explains a repo without an agent.yaml, with its standards and a way to the Standards board", () => {
    const item = find(items(), "repo:bare");
    const c = panelContentFor(item, ctx());
    expect(c).toMatchObject({ kicker: "Repository · no agent.yaml", title: "bare", sub: "private repo" });
    const html = body(item);
    expect(text(html)).toContain("This repository has no agent.yaml in its root, so it is not on the public Living Map. Adding an agent.yaml is the first step.");
    const met = tally(board("bare", false).checks).met;
    expect(text(html)).toContain(`${met} of the 9 standards are in place`);
    expect(html).toContain('href="/standards"');
    expect(html).toContain('href="https://github.com/SAAF-Project/bare"');
    expect(text(html)).toContain("Visibility private");
    expect(text(html)).toContain("No plan is linked to this repo.");
  });

  it("explains why a repo with an agent.yaml is not shown as an agent while discovery is off", () => {
    const list = buildItems([agent, ghost], [board("template", true)], [], PARTS, false).items;
    const t = text(body(find(list, "repo:template")));
    expect(panelContentFor(find(list, "repo:template"), ctx()).kicker).toBe("Repository · agent.yaml not on the public Living Map");
    expect(t).toContain("the public Living Map does not list it (repos.txt)");
    expect(t).toContain("switched off until the Living Map maintainers agree");
    expect(t).not.toContain("may still be the template");
  });

  it("does not call a repo that could not be checked missing, and explains an unusable file", () => {
    expect(text(body(find(items(), "repo:unchecked")))).toContain("never counted as missing");
    expect(text(body(find(items(), "repo:template")))).toContain("has an agent.yaml, but it is not used as an agent here");
  });

  it("offers to open the plan on a repo, and calls the right function", () => {
    const list = items([plan("p1", { repo: { name: "planned", url: "u", source: "s" } })]);
    const item = find(list, "repo:planned");
    const html = body(item);
    expect(text(html)).toContain("The plan on this repo: Plan p1");
    expect(html).toContain("open the plan");
  });

  it("shows a plan with its stage, its summary and a neutral line about the missing repo", () => {
    const item = find(items([plan("p2")]), "plan:p2");
    const c = panelContentFor(item, ctx());
    expect(c).toMatchObject({ kicker: "Plan · Workflow", title: "Plan p2", sub: "hackathon-x · Draft" });
    const t = text(body(item));
    expect(t).toContain("Building");
    expect(t).toContain("Samples audit evidence.");
    expect(t).toContain("No repo is linked to this plan yet.");
    expect(t).toContain("can mean a missing link rather than missing work");
    expect(body(item)).toContain("Open the full plan");
  });

  it("says a plan that needs no repo needs none", () => {
    expect(text(body(find(items([plan("p3", { repo_status: "not-needed" })]), "plan:p3")))).toContain("This plan does not need a repo.");
  });

  it("closes through the context, so Esc and the panel agree", () => {
    const close = vi.fn();
    panelContentFor(find(items(), "repo:bare"), ctx({ close })).onClose();
    expect(close).toHaveBeenCalledTimes(1);
  });
});
