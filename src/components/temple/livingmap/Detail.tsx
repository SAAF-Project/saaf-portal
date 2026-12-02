import { REPO_LABEL } from "../colors";
import { KIND_LABEL } from "../glyphs";
import type { PanelOverride } from "../panelContent";
import { STAGES } from "../stages";
import { STANDARDS, tally } from "../standards/standards";
import { AgentSections, Row, Sec } from "./AgentSections";
import { whenUtc } from "./format";
import type { AgentItem, BoardItem, PlanItem, RepoItem } from "./items";
import type { LivingMapAgent } from "./types";

// What the side panel shows for an item of the Living Map view. The panel draws the header; this is the body.

export interface DetailContext {
  mapDate: string | null;
  islandLabel: (id: string | null) => string;
  /** The agents by lower-case repo, so a dependency can be opened. */
  byRepo: Map<string, LivingMapAgent>;
  /** Opens the full plan in the engine's own panel. */
  openPlan: (slug: string) => void;
  /** Opens another agent in this panel. */
  openAgent: (repo: string) => void;
  /** Clears the selection (the panel then shows the panel of the focus again). */
  close: () => void;
}

const REPO_SENTENCE = {
  missing: "This repository has no agent.yaml in its root, so it is not on the public Living Map. Adding an agent.yaml is the first step.",
  unusable: "This repository has an agent.yaml, but it is not used as an agent here. The file may still be the template, or it could not be read.",
  unlisted: "This repository has an agent.yaml, but the public Living Map does not list it (repos.txt), so it is not shown as an agent here yet. Showing such repositories is switched off until the Living Map maintainers agree.",
  unknown: "The portal could not check whether this repository has an agent.yaml. That is never counted as missing.",
} as const;

const REPO_KICKER = {
  missing: "Repository · no agent.yaml",
  unusable: "Repository · agent.yaml not usable",
  unlisted: "Repository · agent.yaml not on the public Living Map",
  unknown: "Repository · could not be checked",
} as const;

function RepoBody({ item, ctx }: { item: RepoItem; ctx: DetailContext }) {
  const t = tally(item.repo.checks);
  const pushed = whenUtc(item.repo.pushed_at);
  return (
    <>
      <p>{REPO_SENTENCE[item.agentYaml]}</p>
      <Sec title="Repository" open>
        <dl className="lm-facts">
          <Row label="Repository"><a href={item.repo.url} target="_blank" rel="noreferrer">SAAF-Project/{item.repo.name}</a></Row>
          <Row label="Visibility">{item.repo.private ? "private" : "public"}</Row>
          {pushed && <Row label="Last push">{pushed}</Row>}
          {item.repo.default_branch && <Row label="Default branch">{item.repo.default_branch}</Row>}
        </dl>
      </Sec>
      <Sec title="Standards" meta={`${t.met} of ${t.total}`} open>
        <p>
          {t.met} of the {STANDARDS.length} standards are in place
          {t.unknown > 0 ? `, and ${t.unknown} could not be checked` : ""}.
        </p>
        <p><a href="/standards">Open the Standards board</a></p>
      </Sec>
      <Sec title="Plan" meta={item.plan ? "linked" : "none"} open>
        {item.plan ? (
          <p>
            The plan on this repo: <strong>{item.plan.title}</strong> · <button className="linkish" onClick={() => ctx.openPlan(item.plan!.slug)}>open the plan</button>
          </p>
        ) : (
          <p className="hint">No plan is linked to this repo. The match is on the repo name, and only a few plans name a repo yet.</p>
        )}
      </Sec>
    </>
  );
}

const PLAN_REPO_SENTENCE: Record<string, string> = {
  missing: "No repo is linked to this plan yet. Only plans that name a repo in the plan file are matched, so this can mean a missing link rather than missing work.",
  "not-needed": "This plan does not need a repo.",
  "main-repo": "The code of this plan is in the main SAAF-Project repo.",
  dedicated: "The plan names a repo that is not on the standards board.",
  duplicate: "The plan names more than one repo, and none of them is on the standards board.",
};

function PlanBody({ item, ctx }: { item: PlanItem; ctx: DetailContext }) {
  const plan = item.plan;
  const stage = STAGES[plan.stage] ?? STAGES[0];
  return (
    <>
      <div className="stat plan-stat">
        <span className="stat-text">
          <span className="stage-chip" style={{ background: stage.color }}>{stage.label}</span>
          <span className="hint">{stage.hint}</span>
        </span>
      </div>
      <p>{plan.problem_summary || "No summary."}</p>
      <Sec title="Repository" meta={REPO_LABEL[plan.repo_status]} open>
        <p>{PLAN_REPO_SENTENCE[plan.repo_status] ?? REPO_LABEL[plan.repo_status]}</p>
      </Sec>
      <button className="link-btn" onClick={() => ctx.openPlan(plan.slug)}>Open the full plan</button>
    </>
  );
}

/** The panel content for an item: its kind above the title, its repo or session under it. */
export function panelContentFor(item: BoardItem, ctx: DetailContext): PanelOverride {
  const base = { key: item.id, onClose: ctx.close };
  if (item.kind === "agent") return agentContent(item, ctx, base);
  if (item.kind === "repo") return { ...base, kicker: REPO_KICKER[item.agentYaml], title: item.title, sub: item.repo.private ? "private repo" : "public repo", body: <RepoBody item={item} ctx={ctx} /> };
  return { ...base, kicker: `Plan · ${KIND_LABEL[item.plan.kind]}`, title: item.title, sub: `${item.plan.session} · ${item.plan.status}`, body: <PlanBody item={item} ctx={ctx} /> };
}

function agentContent(item: AgentItem, ctx: DetailContext, base: { key: string; onClose: () => void }): PanelOverride {
  return {
    ...base,
    kicker: item.agent.status === "unmapped" ? "Named as a dependency only" : "Agent",
    title: item.agent.name,
    sub: item.agent.repo,
    body: <AgentSections agent={item.agent} mapDate={ctx.mapDate} islandLabel={ctx.islandLabel} plan={item.plan} mismatches={item.mismatches} byRepo={ctx.byRepo} onOpenAgent={ctx.openAgent} onOpenPlan={ctx.openPlan} />,
  };
}
