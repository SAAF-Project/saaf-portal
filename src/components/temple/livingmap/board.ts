import type { Focus, PartRecord } from "../types";
import { itemForPlan, type AgentItem, type BoardItem, type PlanItem, type RepoItem } from "./items";
import type { LivingMapAgent } from "./types";

// The logic of the Living Map view, apart from React: which items stand in which column, what the layers and filters
// keep, which item is selected and which tag a card shows. Pure, so the tests can use it.

export const NOT_PLACED = "not-placed";

/** Which kinds of item are on the board. Agents only at first sight; repos and plans are switched on by their chips. */
export interface Layers {
  agents: boolean;
  repos: boolean;
  plans: boolean;
}
export const DEFAULT_LAYERS: Layers = { agents: true, repos: false, plans: false };

export interface Column {
  id: string;
  title: string;
  kind: "part" | "not-placed";
  agents: AgentItem[];
  repos: RepoItem[];
  plans: PlanItem[];
  /** Items that match the filters but are in a layer that is switched off, per kind. */
  hidden: { agents: number; repos: number; plans: number };
  /** Items in the layers that are on, before the search and filters: what "3 of 12" is out of. */
  total: number;
}

const byTitle = (a: BoardItem, b: BoardItem) => a.title.toLowerCase().localeCompare(b.title.toLowerCase()) || a.id.localeCompare(b.id);

/**
 * One column per part of the project, in the order of the temple, then one for what is not placed in a part yet. An empty
 * part is still shown: a gap is information. The part for plans that are not placed yet ("quarry") is no column.
 */
export function columnsFor(items: BoardItem[], parts: Pick<PartRecord, "id" | "name" | "kind" | "position">[], layers: Layers, filter: AgentFilter): Column[] {
  const real = parts.filter((p) => p.kind !== "annex" && p.kind !== "quarry").sort((a, b) => a.position - b.position);
  const make = (id: string, title: string, kind: Column["kind"]): Column => ({ id, title, kind, agents: [], repos: [], plans: [], hidden: { agents: 0, repos: 0, plans: 0 }, total: 0 });
  const cols = new Map<string, Column>(real.map((p) => [p.id, make(p.id, p.name, "part")]));
  const loose = make(NOT_PLACED, "Not placed in a part yet", "not-placed");
  const any = { loose: 0 };

  for (const item of items) {
    const col = (item.part ? cols.get(item.part) : undefined) ?? loose;
    if (col === loose) any.loose++;
    const layer = item.kind === "agent" ? "agents" : item.kind === "repo" ? "repos" : "plans";
    if (layers[layer]) col.total++;
    if (!matchesItem(item, filter)) continue;
    if (!layers[layer]) col.hidden[layer]++;
    else if (item.kind === "agent") col.agents.push(item);
    else if (item.kind === "repo") col.repos.push(item);
    else col.plans.push(item);
  }
  const out = [...cols.values()];
  if (any.loose > 0) out.push(loose);
  for (const c of out) {
    c.agents.sort(byTitle);
    c.repos.sort(byTitle);
    c.plans.sort(byTitle);
  }
  return out;
}

export type Flag = "unconfirmed" | "issues" | "slots" | "differs";
export const FLAGS: { id: Flag; label: string; hint: string }[] = [
  { id: "unconfirmed", label: "Unconfirmed", hint: "The owners have not confirmed the part and maturity, or the agent is only a seed" },
  { id: "issues", label: "Public checks failing", hint: "The public Living Map's own checks found something" },
  { id: "slots", label: "Looking for people", hint: "The owners are looking for contributors" },
  { id: "differs", label: "Sources differ", hint: "The plan, the public Living Map and the agent.yaml do not all say the same" },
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

/**
 * The search looks in every kind of item; the maturity and flag filters are about agents, so while one of them is on
 * only agents can match.
 */
export function matchesItem(item: BoardItem, filter: AgentFilter): boolean {
  if (item.kind === "agent") return matchesAgent(item.agent, filter, item.mismatches.length > 0);
  if (filter.maturity.length > 0 || filter.flags.length > 0) return false;
  const needle = filter.text.trim().toLowerCase();
  if (!needle) return true;
  const own = item.kind === "repo" ? [item.repo.name, item.plan?.title] : [item.plan.slug, item.plan.title, item.plan.problem_summary, item.plan.kind];
  return own.filter(Boolean).join(" ").toLowerCase().includes(needle);
}

export const toggle = <T,>(list: T[], item: T): T[] => (list.includes(item) ? list.filter((x) => x !== item) : [...list, item]);

/** Where the engine's focus is, as a key: a pick in the view belongs to the focus it was made at. */
export const focusKey = (f: Focus): string =>
  f.level === "plan" ? `plan/${f.slug}` : f.level === "part" ? `part/${f.partId}` : f.level === "annex" ? `annex/${f.slug ?? ""}` : "project";

/**
 * The selected item. A pick lapses when the engine moves on (Esc, the breadcrumb, a plan opened from somewhere else); the
 * view then follows the engine again, and the item that stands for the focused plan is selected.
 */
export function selectedItemId(picked: { id: string; at: string } | null, focus: Focus, items: BoardItem[]): string | null {
  if (picked && picked.at === focusKey(focus)) return picked.id;
  if (focus.level === "plan") return itemForPlan(items, focus.slug)?.id ?? null;
  return null;
}

export interface Tag {
  text: string;
  kind: "warn" | "diff" | "plain";
}

/** What can be said about an agent on its card, most important first. The card shows the first; the panel has the rest. */
export function agentTags(agent: LivingMapAgent, mismatched: boolean): Tag[] {
  const tags: Tag[] = [];
  // The rare, actionable states come first; "unconfirmed" (most agents) comes last, so it does not hide them on the card.
  if (agent.status === "unmapped") tags.push({ text: "named as a dependency only", kind: "warn" });
  if (agent.differences.length > 0 || mismatched) tags.push({ text: "differs", kind: "diff" });
  if (agent.warnings.length > 0 && agent.status !== "unmapped") tags.push({ text: `${agent.warnings.length} ${agent.warnings.length === 1 ? "check" : "checks"}`, kind: "plain" });
  if ((agent.open_slots ?? 0) > 0) tags.push({ text: `${agent.open_slots} open`, kind: "plain" });
  if (agent.status !== "unmapped" && !agent.confirmed) tags.push({ text: agent.source_kind === "seed" ? "seed" : "unconfirmed", kind: "warn" });
  return tags;
}

export type Picked = { id: string; at: string } | null;

/**
 * What a click on an item does. A click on the selected item closes it. Any other click selects it, and when the engine
 * has a plan open the engine goes back to the overview first, so there is only ever one selection.
 */
export function pickItem(itemId: string, highlighted: string | null, focus: Focus): { picked: Picked; focus: Focus | null } {
  if (itemId === highlighted) return { picked: null, focus: null };
  return { picked: { id: itemId, at: "project" }, focus: focus.level !== "project" ? { level: "project" } : null };
}

/** The item the side panel shows: the one that was clicked, for as long as the engine is where it was. */
export function shownItem(picked: Picked, focus: Focus, items: BoardItem[]): BoardItem | undefined {
  return picked && picked.at === focusKey(focus) ? items.find((i) => i.id === picked.id) : undefined;
}
