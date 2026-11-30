import type { PartRecord } from "../types";
import { joinPlansAndAgents, type JoinPlan, type Mismatch, type PlanLink } from "./join";
import type { LivingMapAgent, LivingMapPayload } from "./types";

// What the side panel needs to show the agent.yaml of the agent behind a plan: the join with the plans, worked out once.

export interface LivingForPanel {
  /** By plan slug: the agents on the plan's repos. */
  agentsOf: Map<string, LivingMapAgent[]>;
  /** By lower-case agent repo: the plan it stands on. */
  planOf: Map<string, PlanLink>;
  mismatches: Map<string, Mismatch[]>;
  byRepo: Map<string, LivingMapAgent>;
  mapDate: string | null;
  islandLabel: (id: string | null) => string;
}

/** The name of a part by its id: the project's own names first, then the labels the public map carries. */
export function islandLabeller(payload: LivingMapPayload | null, parts: Pick<PartRecord, "id" | "name">[]): (id: string | null) => string {
  const names = new Map<string, string>([...(payload?.meta.islands ?? []).map((i) => [i.id, i.label] as [string, string]), ...parts.map((p) => [p.id, p.name] as [string, string])]);
  return (id) => (id ? (names.get(id) ?? id) : "not stated");
}

/** Undefined while there is nothing to show, so the panel stays exactly as it was. */
export function livingForPanel(data: { plans: JoinPlan[]; parts: Pick<PartRecord, "id" | "name">[] }, payload: LivingMapPayload | null): LivingForPanel | undefined {
  if (!payload || payload.agents.length === 0) return undefined;
  const join = joinPlansAndAgents(data.plans, payload.agents);
  return {
    agentsOf: join.agentsOf,
    planOf: join.planOf,
    mismatches: join.mismatches,
    byRepo: new Map(payload.agents.map((a) => [a.repo.toLowerCase(), a])),
    mapDate: payload.meta.generated_at,
    islandLabel: islandLabeller(payload, data.parts),
  };
}
