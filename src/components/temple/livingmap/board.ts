import type { Focus, PartRecord } from "../types";
import type { LivingMapAgent } from "./types";

// The logic of the Living Map view, apart from React: which agents stand in which column, what the filters keep, which
// agent is selected and the line that sums it up. Pure, so the tests can use it.

export const OTHER = "other";
export const NOT_MAPPED = "not-mapped";

export interface Column {
  id: string;
  title: string;
  agents: LivingMapAgent[];
  /** A part of the project (always shown, even without agents) or one of the two catch-all columns (only when used). */
  kind: "part" | "other" | "not-mapped";
}

const byName = (a: LivingMapAgent, b: LivingMapAgent) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()) || a.repo.localeCompare(b.repo);

/**
 * One column per part of the project, in the order of the temple, then the agents whose part is not one of these, then
 * the agents the map only knows as somebody's dependency. An empty part is still shown: a gap is information.
 */
export function columnsFor(agents: LivingMapAgent[], parts: Pick<PartRecord, "id" | "name" | "kind" | "position">[]): Column[] {
  const real = parts.filter((p) => p.kind !== "annex").sort((a, b) => a.position - b.position);
  const cols = new Map<string, Column>(real.map((p) => [p.id, { id: p.id, title: p.name, agents: [], kind: "part" }]));
  const other: Column = { id: OTHER, title: "Other", agents: [], kind: "other" };
  const notMapped: Column = { id: NOT_MAPPED, title: "Not yet mapped", agents: [], kind: "not-mapped" };
  for (const agent of agents) {
    if (agent.status === "unmapped") {
      notMapped.agents.push(agent);
      continue;
    }
    const column = agent.island ? cols.get(agent.island) : undefined;
    (column ?? other).agents.push(agent);
  }
  const out = [...cols.values(), other, notMapped].filter((c) => c.kind === "part" || c.agents.length > 0);
  for (const c of out) c.agents.sort(byName);
  return out;
}

export type Flag = "unconfirmed" | "issues" | "slots" | "differs";
export const FLAGS: { id: Flag; label: string; hint: string }[] = [
  { id: "unconfirmed", label: "Unconfirmed", hint: "The repo owner has not reviewed this agent.yaml, or the agent is only a seed" },
  { id: "issues", label: "Checks failing", hint: "The Living Map's own checks found something" },
  { id: "slots", label: "Open slots", hint: "The owners are looking for contributors" },
  { id: "differs", label: "Differences", hint: "The plan, the public map and the agent.yaml do not all say the same" },
];

export interface AgentFilter {
  text: string;
  /** Maturity keys; empty = all. */
  maturity: string[];
  flags: Flag[];
}

export const NO_FILTER: AgentFilter = { text: "", maturity: [], flags: [] };
export const isFiltering = (f: AgentFilter): boolean => f.text.trim() !== "" || f.maturity.length > 0 || f.flags.length > 0;

/** Whether the agent shows. Every chosen flag must hold, one of the chosen maturities must match, and the text must be somewhere in it. */
export function matchesAgent(agent: LivingMapAgent, filter: AgentFilter, hasMismatch: boolean): boolean {
  if (filter.maturity.length > 0 && !(agent.maturity && filter.maturity.includes(agent.maturity))) return false;
  const holds: Record<Flag, boolean> = {
    unconfirmed: !agent.confirmed,
    issues: agent.warnings.length > 0,
    slots: (agent.open_slots ?? 0) > 0,
    differs: agent.differences.length > 0 || hasMismatch,
  };
  if (!filter.flags.every((f) => holds[f])) return false;
  const needle = filter.text.trim().toLowerCase();
  if (!needle) return true;
  const haystack = [agent.name, agent.repo, agent.description, agent.category, agent.language, agent.island, ...agent.tags].filter(Boolean).join(" ").toLowerCase();
  return haystack.includes(needle);
}

export const toggle = <T,>(list: T[], item: T): T[] => (list.includes(item) ? list.filter((x) => x !== item) : [...list, item]);

/** Where the engine's focus is, as a key: a pick in the view belongs to the focus it was made at. */
export const focusKey = (f: Focus): string =>
  f.level === "plan" ? `plan/${f.slug}` : f.level === "part" ? `part/${f.partId}` : f.level === "annex" ? `annex/${f.slug ?? ""}` : "project";

/**
 * The selected agent (lower-case repo). A pick lapses when the engine moves on (Esc, the side panel, the back button); the
 * view then follows the engine again, and the agent of the focused plan is selected.
 */
export function selectedAgent(picked: { repo: string; at: string } | null, focus: Focus, agentsOf: Map<string, LivingMapAgent[]>): string | null {
  if (picked && picked.at === focusKey(focus)) return picked.repo.toLowerCase();
  if (focus.level === "plan") return agentsOf.get(focus.slug)?.[0]?.repo.toLowerCase() ?? null;
  return null;
}

export interface Summary {
  agents: number;
  confirmed: number;
  onPlan: number;
  checksFailing: number;
}

export function summarise(agents: LivingMapAgent[], onPlan: number): Summary {
  const real = agents.filter((a) => a.status !== "unmapped");
  return { agents: real.length, confirmed: real.filter((a) => a.confirmed).length, onPlan, checksFailing: real.filter((a) => a.warnings.length > 0).length };
}
