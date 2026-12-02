// Shapes of the Living Map data in SAAF Visualised. Two sources are joined per agent:
//  - map.json of SAAF-Project/saaf-living-map (public, validated by its build, hours behind): `MapAgent`;
//  - the agent's own agent.yaml, read live by the server for signed-in members: `Manifest`.
// `LivingMapAgent` is the merged result the API serves. The mandate, owners and plan of agent.yaml exist only there, never in
// a public file. Keys outside the list below are dropped by the server, as the Living Map's own build does.

/** What the server could do with the agent's own agent.yaml. */
export type ManifestStatus =
  | "read" // read and parsed
  | "absent" // not read: no token, or the agent has none (a seed)
  | "unreadable" // GitHub did not answer for this repo; the public data is shown instead
  | "invalid"; // the file is there but is not a usable manifest (not YAML, too large, anchors, a placeholder template)

export interface ForbiddenAction {
  action: string;
  rationale: string | null;
}

export interface Mandate {
  purpose?: string;
  allowed_tools: string[];
  forbidden_actions: ForbiddenAction[];
  trusted_inputs: string[];
  human_approval_required_for: string[];
  evidence_policy?: string;
  max_runtime_minutes?: number;
  sharing?: string;
}

/** An agent.yaml as authored, after defensive parsing. A field that is missing or has the wrong type is undefined. */
export interface Manifest {
  name?: string;
  repo?: string;
  island?: string;
  maturity?: string;
  category?: string;
  language?: string;
  description?: string;
  tags: string[];
  depends_on: string[];
  open_slots?: number;
  /** The value as authored: undefined when the line is missing (the Living Map then assumes true for a repo's own file). */
  confirmed?: boolean;
  mandate?: Mandate;
  owners?: string[];
  plan?: string;
  review?: Record<string, unknown>;
}

/** One agent as map.json publishes it (the allowlisted fields of saaf-living-map's build). */
export interface MapAgent {
  repo: string;
  name?: string;
  island?: string;
  maturity?: string;
  category?: string;
  language?: string;
  description?: string;
  tags?: string[];
  depends_on?: string[];
  used_by?: string[];
  open_slots?: number;
  status?: string; // mapped | unmapped | invalid
  source_kind?: string; // repo | seed
  source?: string;
  warnings?: string[];
  has_mandate?: boolean;
  confirmed?: boolean;
  review?: Record<string, unknown>;
}

/** Where the public map and the live file disagree. Expected for a while after a change (the map is rebuilt on a best-effort schedule, often hours apart). */
export interface Difference {
  field: string;
  map: string;
  live: string;
}

export interface LivingMapAgent {
  repo: string; // owner/name
  name: string;
  island: string | null;
  maturity: string | null;
  category: string | null;
  language: string | null;
  description: string | null;
  tags: string[];
  depends_on: string[];
  used_by: string[];
  open_slots: number | null;
  /** Live file wins; else the map's value (a seed defaults to unconfirmed in the map). The owners' own statement, not verified. */
  confirmed: boolean;
  /** What the file itself says (undefined = no such line, or no file read). */
  confirmed_declared: boolean | undefined;
  /** mapped | unmapped | invalid, as map.json says; "mapped" for an agent only found in its repo. */
  status: string;
  source_kind: "repo" | "seed" | "unknown";
  /** The checks of the Living Map's build for this agent, as published with map.json (see MapMeta.generated_at). */
  warnings: string[];
  /** The Living Map's verdict: a mandate is declared and passes every check. null = the map does not know this agent. */
  has_mandate: boolean | null;
  review: Record<string, unknown> | null;
  manifest: Manifest | null;
  manifest_status: ManifestStatus;
  /** Why the file was not used, when manifest_status is "invalid" or "unreadable". Never contains the file's text. */
  manifest_note: string | null;
  differences: Difference[];
}

export interface MapMeta {
  /** When map.json last changed (its own generated_at). */
  generated_at: string | null;
  islands: { id: string; label: string }[];
  maturity_levels: { key: string; label: string }[];
  summary: Record<string, unknown> | null;
}

export interface LivingMapPayload {
  meta: MapMeta;
  agents: LivingMapAgent[];
  /**
   * "live" = map.json was read from GitHub. "repos-only" = it could not be read; only agents with their own agent.yaml
   * are shown. "unavailable" = nothing could be read (no token, or GitHub did not answer). There is no bundled copy of
   * map.json: this repo is public and the map names repos that are private.
   */
  source: "live" | "repos-only" | "unavailable";
  /** How many agent.yaml files were read, and how many repos should have been read but could not be. */
  manifests_read: number;
  manifests_unreadable: number;
  /**
   * Whether the server shows an agent.yaml of a repo the public map does not list (LIVING_MAP_DISCOVERY=on). Off: such a
   * repo is not shown as an agent. Absent = an older server; treated as on.
   */
  discovery?: boolean;
}
