import type { RepoStandards } from "../../../lib/repo-standards";
import { marksFromPlans, repoKey } from "../standards/marks";
import type { PlanRecord } from "../types";
import { agentKey, joinPlansAndAgents, type Join, type Mismatch, type PlanLink } from "./join";
import type { LivingMapAgent } from "./types";

// The complete overview of the Living Map view: three kinds of thing on one board, merged on the repo name so nothing is
// shown twice. Pure: no React, so the tests can use it.
//   agent  an agent of the Living Map (it has an agent.yaml, or is a seed). A plan on its repo is part of its card.
//   repo   a repo of the organisation that is not an agent: no agent.yaml, or one that cannot be used. A plan on it is part of its row.
//   plan   a plan none of whose repos is an agent or a repo of the organisation (most plans have no repo yet).

export type ItemPlan = Pick<PlanRecord, "slug" | "title" | "stage" | "stage_key" | "part" | "track_source" | "repo" | "repo_alternatives" | "kind" | "repo_status" | "problem_summary" | "session" | "status">;

/** What the standards board says about agent.yaml in the repo's root. */
export type YamlState = "missing" | "unusable" | "unlisted" | "unknown";

export interface AgentItem {
  kind: "agent";
  id: string;
  title: string;
  part: string | null;
  agent: LivingMapAgent;
  plan: PlanLink | undefined;
  mismatches: Mismatch[];
}
export interface RepoItem {
  kind: "repo";
  id: string;
  title: string;
  part: string | null;
  repo: RepoStandards;
  plan: PlanLink | undefined;
  agentYaml: YamlState;
}
export interface PlanItem {
  kind: "plan";
  id: string;
  title: string;
  part: string | null;
  plan: ItemPlan;
}
export type BoardItem = AgentItem | RepoItem | PlanItem;

export interface BoardItems {
  items: BoardItem[];
  join: Join;
}

/**
 * `partIds` are the columns of the board; an item whose part is not one of them (no part, or the plans' "not yet placed"
 * part) has `part: null` and goes in the last column. A dependency the map only knows by name has no part either.
 */
/** `discovery` = the server shows an agent.yaml of a repo the public map does not list; off, such a repo is "unlisted", not "unusable". */
export function buildItems(agents: LivingMapAgent[], repos: RepoStandards[] | null, plans: ItemPlan[], partIds: ReadonlySet<string>, discovery = true): BoardItems {
  const join = joinPlansAndAgents(plans, agents);
  const marks = marksFromPlans(plans);
  const bySlug = new Map(plans.map((p) => [p.slug, p]));
  const placed = (part: string | null | undefined): string | null => (part && partIds.has(part) ? part : null);
  const items: BoardItem[] = [];

  const agentKeys = new Set<string>();
  for (const agent of agents) {
    agentKeys.add(repoKey(agent.repo));
    const key = agentKey(agent);
    items.push({ kind: "agent", id: `agent:${key}`, title: agent.name, part: agent.status === "unmapped" ? null : placed(agent.island), agent, plan: join.planOf.get(key), mismatches: join.mismatches.get(key) ?? [] });
  }

  const repoKeys = new Set<string>();
  for (const repo of repos ?? []) {
    const key = repoKey(repo.name);
    if (agentKeys.has(key)) continue; // an agent already stands for this repo
    repoKeys.add(key);
    const mark = marks.get(key);
    const plan = mark ? bySlug.get(mark.slug) : undefined;
    const link: PlanLink | undefined = mark && plan ? { slug: plan.slug, title: mark.title, stage_key: plan.stage_key, primary: mark.primary } : undefined;
    const check = repo.checks["agent-yaml"];
    items.push({ kind: "repo", id: `repo:${key}`, title: repo.name, part: placed(plan?.part), repo, plan: link, agentYaml: check === false ? "missing" : check === true ? (discovery ? "unusable" : "unlisted") : "unknown" });
  }

  for (const plan of plans) {
    const named = [plan.repo, ...(plan.repo_alternatives ?? [])].filter((r): r is NonNullable<typeof r> => !!r).map((r) => repoKey(r.name));
    if (named.some((k) => agentKeys.has(k) || repoKeys.has(k))) continue; // shown with its agent or repo
    items.push({ kind: "plan", id: `plan:${plan.slug}`, title: plan.title || plan.slug, part: placed(plan.part), plan });
  }
  return { items, join };
}

export interface Coverage {
  /** Null while the list of repos is not available. */
  repos: { withAgentYaml: number; total: number } | null;
  plans: { withCode: number; total: number };
  agents: { confirmed: number; total: number };
}

const HAS_CODE = new Set(["dedicated", "duplicate", "main-repo"]);

/** The headline numbers: how much of the organisation is on the map. A dependency the map only knows by name is not an agent. */
export function coverage(agents: LivingMapAgent[], repos: RepoStandards[] | null, plans: Pick<PlanRecord, "repo_status">[]): Coverage {
  const real = agents.filter((a) => a.status !== "unmapped");
  const eligible = plans.filter((p) => p.repo_status !== "not-needed");
  return {
    repos: repos ? { withAgentYaml: repos.filter((r) => r.checks["agent-yaml"] === true).length, total: repos.length } : null,
    plans: { withCode: eligible.filter((p) => HAS_CODE.has(p.repo_status)).length, total: eligible.length },
    agents: { confirmed: real.filter((a) => a.confirmed).length, total: real.length },
  };
}

export interface LayerCounts {
  agents: number;
  repos: number;
  plans: number;
}

export const layerCounts = (items: BoardItem[]): LayerCounts => ({
  agents: items.filter((i) => i.kind === "agent" && i.agent.status !== "unmapped").length,
  repos: items.filter((i) => i.kind === "repo").length,
  plans: items.filter((i) => i.kind === "plan").length,
});

/** The item that stands for a plan: its agent (the plan's own repo first), else its repo, else the plan itself. */
export function itemForPlan(items: BoardItem[], slug: string): BoardItem | undefined {
  const agents = items.filter((i): i is AgentItem => i.kind === "agent" && i.plan?.slug === slug).sort((a, b) => Number(b.plan?.primary) - Number(a.plan?.primary));
  return agents[0] ?? items.find((i) => i.kind === "repo" && i.plan?.slug === slug) ?? items.find((i) => i.kind === "plan" && i.plan.slug === slug);
}

/**
 * One line that adds the repo numbers up: every repo of the organisation is an agent here, or under Repos for a reason.
 * Null while the list of repos is not available. Counted from the board's own items, so it cannot disagree with them.
 */
export function repoSummary(items: BoardItem[], repos: Pick<RepoStandards, "name">[] | null): string | null {
  if (!repos?.length) return null;
  const onBoard = new Set(repos.map((r) => repoKey(r.name)));
  const agents = items.filter((i): i is AgentItem => i.kind === "agent" && onBoard.has(repoKey(i.agent.repo)));
  const named = agents.filter((i) => i.agent.status === "unmapped").length;
  const asAgents = agents.length - named;
  const rows = items.filter((i): i is RepoItem => i.kind === "repo");
  const n = (state: YamlState) => rows.filter((r) => r.agentYaml === state).length;
  const have = (count: number) => (count === 1 ? "has" : "have");
  const are = (count: number) => (count === 1 ? "is" : "are");
  const [unlisted, missing, unusable, unknown] = [n("unlisted"), n("missing"), n("unusable"), n("unknown")];
  const reasons = [
    unlisted && `${unlisted} ${have(unlisted)} an agent.yaml that isn't on the public Living Map yet`,
    missing && `${missing} ${have(missing)} no agent.yaml`,
    unusable && `${unusable} ${have(unusable)} an agent.yaml that can't be used`,
    unknown && `${unknown} could not be checked`,
  ].filter((r): r is string => !!r);
  const list = reasons.length > 1 ? `${reasons.slice(0, -1).join(", ")}, and ${reasons[reasons.length - 1]}` : reasons[0];
  const parts = [`Of the ${repos.length} repos, ${asAgents === 1 ? "1 is shown as an agent" : `${asAgents} are shown as agents`}.`];
  if (named) parts.push(`${named} ${are(named)} only named as a dependency.`);
  if (rows.length) parts.push(`The other ${rows.length} ${are(rows.length)} under Repos: ${list}.`);
  return parts.join(" ");
}
