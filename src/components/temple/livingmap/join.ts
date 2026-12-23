import { marksFromPlans, repoKey } from "../standards/marks";
import type { PlanRecord } from "../types";
import type { LivingMapAgent } from "./types";

// Which plan an agent belongs to, and where the plan and the agent's own agent.yaml disagree. The join is on the repo
// name, like the Standards view does it (marksFromPlans); the plans and the agents come from two sources and nothing
// ties them together except that name. Pure: no React, so the tests can use it.

export type JoinPlan = Pick<PlanRecord, "slug" | "title" | "stage" | "stage_key" | "part" | "track_source" | "repo" | "repo_alternatives">;

export interface PlanLink {
  slug: string;
  title: string;
  stage_key: string;
  /** True when the agent's repo is the plan's own repo, false when it is one of the plan's alternatives. */
  primary: boolean;
}

export interface Mismatch {
  field: "island" | "maturity";
  /** What the agent's agent.yaml (or the map) says, and what the plan says. */
  agent: string;
  plan: string;
  /** The plan's part is a proposal of the generator, not the placement in the workstreams appendix. */
  planProposed: boolean;
}

export interface Join {
  /** By agent repo (lower case owner/name). */
  planOf: Map<string, PlanLink>;
  /** By plan slug: the agents that stand on the plan's repos, the plan's own repo first. */
  agentsOf: Map<string, LivingMapAgent[]>;
  /** By agent repo: where plan and agent disagree. Missing = they agree or cannot be compared. */
  mismatches: Map<string, Mismatch[]>;
  onlyAgents: LivingMapAgent[];
  /** Plans that name a repo (their own or an alternative) which is not an agent on the map. */
  onlyPlans: JoinPlan[];
}

/** The stages a manifest can say (the first two stages of a plan have no repo yet, so no manifest says them). */
const MATURITY_KEYS = new Set(["building", "ready", "tested", "improving"]);

export const agentKey = (agent: Pick<LivingMapAgent, "repo">): string => agent.repo.toLowerCase();

export function joinPlansAndAgents(plans: JoinPlan[], agents: LivingMapAgent[]): Join {
  const marks = marksFromPlans(plans);
  const bySlug = new Map(plans.map((p) => [p.slug, p]));
  const planOf = new Map<string, PlanLink>();
  const agentsOf = new Map<string, LivingMapAgent[]>();
  const mismatches = new Map<string, Mismatch[]>();
  const onlyAgents: LivingMapAgent[] = [];
  const claimed = new Set<string>();

  for (const agent of agents) {
    const mark = marks.get(repoKey(agent.repo));
    const plan = mark ? bySlug.get(mark.slug) : undefined;
    if (!mark || !plan) {
      onlyAgents.push(agent);
      continue;
    }
    claimed.add(repoKey(agent.repo));
    planOf.set(agentKey(agent), { slug: plan.slug, title: mark.title, stage_key: plan.stage_key, primary: mark.primary });
    const list = agentsOf.get(plan.slug) ?? [];
    list.push(agent);
    agentsOf.set(plan.slug, list);

    const found: Mismatch[] = [];
    const proposed = plan.track_source !== "workstreams";
    if (agent.island && plan.part !== "quarry" && agent.island !== plan.part) found.push({ field: "island", agent: agent.island, plan: plan.part, planProposed: proposed });
    if (agent.maturity && MATURITY_KEYS.has(plan.stage_key) && agent.maturity !== plan.stage_key) found.push({ field: "maturity", agent: agent.maturity, plan: plan.stage_key, planProposed: proposed });
    if (found.length) mismatches.set(agentKey(agent), found);
  }
  // the plan's own repo first, so a plan with two repos names the main one first
  for (const list of agentsOf.values()) list.sort((a, b) => Number(planOf.get(agentKey(b))?.primary) - Number(planOf.get(agentKey(a))?.primary));

  const onlyPlans = plans.filter((p) => [p.repo, ...(p.repo_alternatives ?? [])].some((r) => r && !claimed.has(repoKey(r.name))));
  return { planOf, agentsOf, mismatches, onlyAgents, onlyPlans };
}
