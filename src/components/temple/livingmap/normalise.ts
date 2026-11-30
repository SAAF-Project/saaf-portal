import type { Difference, ForbiddenAction, LivingMapAgent, Mandate, Manifest, ManifestStatus, MapAgent, MapMeta } from "./types";

// Reads agent.yaml and map.json defensively and merges them. Pure: no React, no network, so the tests can use it.
//
// This file checks SHAPE only (is this a list of texts, is this a number). The rules about what a good manifest
// contains (a tool both allowed and forbidden, change_own_config forbidden, max_runtime_minutes from Ready onward, ...)
// live in saaf-living-map's build and reach us as the `warnings` and `has_mandate` of map.json. They are not copied
// here on purpose: two copies of a rule drift apart.

type Raw = Record<string, unknown>;

const isObject = (v: unknown): v is Raw => typeof v === "object" && v !== null && !Array.isArray(v);

/** A text. Numbers and booleans become text; anything else (a list, a mapping) is not a text. */
function text(v: unknown): string | undefined {
  if (typeof v === "string") return v.trim() === "" ? undefined : v.trim();
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  return undefined;
}

/** A list of texts. A single text is taken as a list of one; other things are dropped item by item. */
function textList(v: unknown): string[] {
  const items = Array.isArray(v) ? v : v === undefined || v === null ? [] : [v];
  return items.map(text).filter((t): t is string => t !== undefined);
}

const integer = (v: unknown): number | undefined => (typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : undefined);
const bool = (v: unknown): boolean | undefined => (typeof v === "boolean" ? v : undefined);

const MAX_DEPTH = 4;
const MAX_ITEMS = 50;
const MAX_TEXT = 2000;

/** Plain, bounded JSON: what an owner wrote under a key we do not know, cut down so it can never be large or odd. */
export function boundedValue(v: unknown, depth = 0): unknown {
  if (typeof v === "string") return v.length > MAX_TEXT ? `${v.slice(0, MAX_TEXT)}…` : v;
  if (typeof v === "number" || typeof v === "boolean" || v === null) return v;
  // js-yaml turns an unquoted date (reviewed_on: 2026-11-24) into a Date; keep it as the text it was written as
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? undefined : v.toISOString();
  if (depth >= MAX_DEPTH) return "[nested too deep]";
  if (Array.isArray(v)) return v.slice(0, MAX_ITEMS).map((item) => boundedValue(item, depth + 1));
  if (isObject(v)) {
    const out: Raw = {};
    for (const key of Object.keys(v).slice(0, MAX_ITEMS)) out[key.slice(0, 100)] = boundedValue(v[key], depth + 1);
    return out;
  }
  return undefined; // dates and anything else js-yaml can produce that JSON cannot carry
}

const KNOWN = new Set([
  "name", "repo", "island", "maturity", "category", "language", "description", "tags", "depends_on", "open_slots",
  "confirmed", "mandate", "owners", "plan", "review",
]);

function parseForbidden(v: unknown): ForbiddenAction[] {
  if (!Array.isArray(v)) return [];
  const out: ForbiddenAction[] = [];
  for (const item of v) {
    if (isObject(item)) {
      const action = text(item.action);
      if (action) out.push({ action, rationale: text(item.rationale) ?? null });
    } else {
      const action = text(item); // the Living Map also accepts a bare name, then without a rationale
      if (action) out.push({ action, rationale: null });
    }
  }
  return out;
}

function parseMandate(v: unknown): Mandate | undefined {
  if (!isObject(v)) return undefined;
  return {
    purpose: text(v.purpose),
    allowed_tools: textList(v.allowed_tools),
    forbidden_actions: parseForbidden(v.forbidden_actions),
    trusted_inputs: textList(v.trusted_inputs),
    human_approval_required_for: textList(v.human_approval_required_for),
    evidence_policy: text(v.evidence_policy),
    max_runtime_minutes: integer(v.max_runtime_minutes),
    sharing: text(v.sharing),
  };
}

/** The agent.yaml as a Manifest, or null when what was parsed is not a mapping at all. Never throws. */
export function normaliseManifest(raw: unknown): Manifest | null {
  if (!isObject(raw)) return null;
  const other: Raw = {};
  for (const key of Object.keys(raw)) {
    if (KNOWN.has(key)) continue;
    const value = boundedValue(raw[key]);
    if (value !== undefined) other[key.slice(0, 100)] = value;
    if (Object.keys(other).length >= MAX_ITEMS) break;
  }
  return {
    name: text(raw.name),
    repo: text(raw.repo),
    island: text(raw.island),
    maturity: text(raw.maturity),
    category: text(raw.category),
    language: text(raw.language),
    description: text(raw.description),
    tags: textList(raw.tags),
    depends_on: textList(raw.depends_on),
    open_slots: integer(raw.open_slots),
    confirmed: bool(raw.confirmed),
    mandate: parseMandate(raw.mandate),
    owners: raw.owners === undefined ? undefined : textList(raw.owners),
    plan: text(raw.plan),
    review: isObject(raw.review) ? (boundedValue(raw.review) as Raw) : undefined,
    other,
  };
}

/** The template repo's agent.yaml keeps its placeholders ("[Agent name]"); such a file describes no agent. */
export function isPlaceholderManifest(m: Manifest): boolean {
  const bracketed = (s: string | undefined) => !!s && /^\[.*\]$/.test(s.trim());
  return bracketed(m.name) || bracketed(m.description) || bracketed(m.mandate?.purpose) || /\[repo-name\]/.test(m.repo ?? "");
}

/** One agent of map.json, or null when it has no repo. Unknown or mistyped fields are dropped. */
export function parseMapAgent(raw: unknown): MapAgent | null {
  if (!isObject(raw)) return null;
  const repo = text(raw.repo);
  if (!repo) return null;
  return {
    repo,
    name: text(raw.name),
    island: text(raw.island),
    maturity: text(raw.maturity),
    category: text(raw.category),
    language: text(raw.language),
    description: text(raw.description),
    tags: textList(raw.tags),
    depends_on: textList(raw.depends_on),
    used_by: textList(raw.used_by),
    open_slots: integer(raw.open_slots),
    status: text(raw.status),
    source_kind: text(raw.source_kind),
    source: text(raw.source),
    warnings: textList(raw.warnings),
    has_mandate: bool(raw.has_mandate),
    confirmed: bool(raw.confirmed),
    review: isObject(raw.review) ? (boundedValue(raw.review) as Raw) : undefined,
  };
}

/** map.json must be the schema this code was written for, or it is not used (as isProgress does for progress.json). */
export function isLivingMap(v: unknown): v is { schema_version: number; agents: unknown[] } & Raw {
  return isObject(v) && v.schema_version === 1 && Array.isArray(v.agents);
}

export function parseMapMeta(map: Raw): MapMeta {
  const labelled = <K extends string>(v: unknown, key: K): ({ label: string } & Record<K, string>)[] =>
    (Array.isArray(v) ? v : [])
      .map((item) => (isObject(item) ? { [key]: text(item[key]), label: text(item.label) } : null))
      .filter((item): item is { label: string } & Record<K, string> => !!item && typeof item[key] === "string" && typeof item.label === "string");
  return {
    generated_at: text(map.generated_at) ?? null,
    islands: labelled(map.islands, "id"),
    maturity_levels: labelled(map.maturity_levels, "key"),
    summary: isObject(map.summary) ? (boundedValue(map.summary) as Raw) : null,
  };
}

const sorted = (list: string[]) => (list.length ? [...list].sort().join(", ") : "none");

function differences(repo: string, map: MapAgent, m: Manifest): Difference[] {
  const out: Difference[] = [];
  const check = (field: string, mapValue: string | undefined, liveValue: string | undefined) => {
    if (mapValue !== undefined && liveValue !== undefined && mapValue !== liveValue) out.push({ field, map: mapValue, live: liveValue });
  };
  check("island", map.island, m.island);
  check("maturity", map.maturity, m.maturity);
  check("description", map.description, m.description);
  check("depends_on", map.depends_on ? sorted(map.depends_on) : undefined, sorted(m.depends_on));
  if (m.confirmed !== undefined && map.confirmed !== undefined) check("confirmed", String(map.confirmed), String(m.confirmed));
  // the Living Map ignores a repo claimed inside the file and uses the repo it read the file from; so do we
  if (m.repo && m.repo.toLowerCase() !== repo.toLowerCase()) out.push({ field: "repo", map: repo, live: m.repo });
  return out;
}

/**
 * One agent from its two sources. The live agent.yaml wins for what the owners decide (island, maturity, confirmed,
 * description, dependencies): the map is rebuilt hourly and is only as new as its last build. Where the two disagree the
 * difference is recorded, not treated as an error. `confirmed` follows the Living Map's own rule: a boolean in the
 * file wins; without one a repo's own file counts as confirmed and a seed does not.
 */
export function mergeAgent(repo: string, map: MapAgent | undefined, manifest: Manifest | null, manifestStatus: ManifestStatus, note: string | null = null): LivingMapAgent {
  const live = manifestStatus === "read" ? manifest : null;
  const sourceKind: LivingMapAgent["source_kind"] = live ? "repo" : map?.source_kind === "repo" ? "repo" : map ? "seed" : "unknown";
  const confirmed = live ? (live.confirmed ?? true) : (map?.confirmed ?? false);
  return {
    repo,
    name: live?.name ?? map?.name ?? repo.split("/").pop() ?? repo,
    island: live?.island ?? map?.island ?? null,
    maturity: live?.maturity ?? map?.maturity ?? null,
    category: live?.category ?? map?.category ?? null,
    language: live?.language ?? map?.language ?? null,
    description: live?.description ?? map?.description ?? null,
    tags: live && live.tags.length ? live.tags : (map?.tags ?? []),
    depends_on: live ? live.depends_on : (map?.depends_on ?? []),
    used_by: map?.used_by ?? [],
    open_slots: live?.open_slots ?? map?.open_slots ?? null,
    confirmed,
    confirmed_declared: live?.confirmed,
    status: map?.status ?? "mapped",
    source_kind: sourceKind,
    warnings: map?.warnings ?? [],
    has_mandate: map?.has_mandate ?? null,
    review: map?.review ?? null,
    manifest: live,
    manifest_status: manifestStatus,
    manifest_note: note,
    differences: live && map ? differences(repo, map, live) : [],
  };
}

/** used_by is the other side of depends_on, worked out from the merged agents so a live change shows at once. */
export function linkUsedBy(agents: LivingMapAgent[]): LivingMapAgent[] {
  const users = new Map<string, string[]>();
  for (const a of agents) {
    for (const target of a.depends_on) {
      const key = target.toLowerCase();
      users.set(key, [...(users.get(key) ?? []), a.repo]);
    }
  }
  return agents.map((a) => ({ ...a, used_by: [...(users.get(a.repo.toLowerCase()) ?? [])].sort() }));
}
