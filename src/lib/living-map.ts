import { load } from "js-yaml";
import { isLivingMap, isPlaceholderManifest, linkUsedBy, mergeAgent, normaliseManifest, parseMapAgent, parseMapMeta } from "../components/temple/livingmap/normalise";
import type { LivingMapAgent, LivingMapPayload, Manifest, ManifestStatus, MapAgent, MapMeta } from "../components/temple/livingmap/types";
import { mapLimited } from "./repo-signals";
import type { StandardsPayload } from "./repo-standards";

// The Living Map data of SAAF Visualised: what saaf-living-map's map.json says about each agent, joined with the agent's
// own agent.yaml read live. Signed-in members only (see /api/living-map): the file carries the mandate, which the public
// map deliberately leaves out.
//
//  - map.json: one call, cached by Next for ten minutes. It is the source of the checks (warnings, has_mandate) that the
//    Living Map's build makes, of the seed agents that have no agent.yaml of their own, and of the dependency ghosts.
//    This repo is public and the map names private repos, so there is no bundled copy of it (unlike progress.json).
//  - agent.yaml: which repos have one is already known from the standards board (shared by every server instance and
//    refreshed about once a minute), so there is no extra scan of the organisation. A file is read again only when its
//    repo was pushed to since the last read, so a refresh costs one call per changed repo.
//
//  - Discovery is a switch, off unless LIVING_MAP_DISCOVERY=on. Off: only repos the public map lists are read live. On: an
//    agent.yaml in any repo of the organisation is shown to members at once, also when the repo is not in the Living Map's
//    repos.txt. Whether that is allowed is an open decision of the Living Map's maintainers (saaf-living-map#41).
//
// Missing data is never an error: a repo that cannot be read keeps its public data and says so.

const ORG = "SAAF-Project";
const API = "https://api.github.com";
const MAP_URL = `${API}/repos/${ORG}/saaf-living-map/contents/map.json`;
const MAP_REVALIDATE_SECONDS = 600;
const CONCURRENCY = 6;
const FAILURE_TTL_MS = 60_000;
const MAX_FILE_CHARS = 64_000;

type Fetch = typeof fetch;

interface Read {
  status: ManifestStatus;
  manifest: Manifest | null;
  note: string | null;
}

const EMPTY_META: MapMeta = { generated_at: null, islands: [], maturity_levels: [], summary: null };

// An alias (*name) lets a small file expand into an enormous one when it is parsed. An agent.yaml has no use for them.
const HAS_ALIAS = /(^|[\s[{,:])\*[A-Za-z_][\w.-]*/m;

/** An agent.yaml as text to a Read. The note says why a file was not used and never quotes the file. */
export function parseManifestText(text: string): Read {
  const invalid = (note: string): Read => ({ status: "invalid", manifest: null, note });
  if (text.length > MAX_FILE_CHARS) return invalid("larger than 64 KB");
  if (HAS_ALIAS.test(text)) return invalid("uses YAML aliases, which are not read");
  let raw: unknown;
  try {
    raw = load(text);
  } catch {
    return invalid("not valid YAML");
  }
  const manifest = normaliseManifest(raw);
  if (!manifest) return invalid("not a YAML mapping");
  if (isPlaceholderManifest(manifest)) return invalid("still has the template placeholders");
  return { status: "read", manifest, note: null };
}

async function readManifest(name: string, token: string, fetchImpl: Fetch): Promise<Read> {
  let res: Response;
  try {
    res = await fetchImpl(`${API}/repos/${ORG}/${encodeURIComponent(name)}/contents/agent.yaml`, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github.raw+json" },
      cache: "no-store", // a merge should show up within the board's minute, not after Next's ten
    });
  } catch {
    return { status: "unreadable", manifest: null, note: "GitHub did not answer" };
  }
  if (res.status === 404) return { status: "absent", manifest: null, note: null };
  if (!res.ok) return { status: "unreadable", manifest: null, note: `GitHub answered ${res.status}` };
  try {
    return parseManifestText(await res.text());
  } catch {
    return { status: "unreadable", manifest: null, note: "the answer could not be read" };
  }
}

// What was read, per repo, and at which push. Kept per server instance; a failure is kept for a minute only.
const kept = new Map<string, { pushedAt: string | null; at: number; read: Read }>();

async function readOnce(name: string, pushedAt: string | null, token: string, fetchImpl: Fetch, now: () => number): Promise<Read> {
  const key = name.toLowerCase();
  const held = kept.get(key);
  if (held && held.pushedAt === pushedAt && (held.read.status !== "unreadable" || now() - held.at < FAILURE_TTL_MS)) return held.read;
  const read = await readManifest(name, token, fetchImpl);
  kept.set(key, { pushedAt, at: now(), read });
  return read;
}

async function fetchMap(token: string, fetchImpl: Fetch): Promise<{ meta: MapMeta; agents: MapAgent[] } | null> {
  try {
    const res = await fetchImpl(MAP_URL, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github.raw+json" },
      next: { revalidate: MAP_REVALIDATE_SECONDS },
    });
    if (!res.ok) return null;
    const json: unknown = await res.json();
    if (!isLivingMap(json)) return null;
    const agents = json.agents.map(parseMapAgent).filter((a): a is MapAgent => a !== null);
    return { meta: parseMapMeta(json), agents };
  } catch {
    return null;
  }
}

const defaultBoard = async (): Promise<StandardsPayload> => (await import("./shared-loaders")).sharedBoard();

export interface LoadOptions {
  fetchImpl?: Fetch;
  token?: string;
  /** Where the list of repos and their checks comes from; the shared standards board by default. */
  board?: () => Promise<StandardsPayload>;
  now?: () => number;
  /** Show an agent.yaml of a repo the public map does not list. Default: LIVING_MAP_DISCOVERY=on, else off. */
  discovery?: boolean;
}

const slugOf = (repo: string) => repo.toLowerCase();
const ownerOf = (repo: string) => repo.split("/")[0]?.toLowerCase() ?? "";
const nameOf = (repo: string) => repo.split("/").pop() ?? repo;

/** The Living Map data for a signed-in member. Never throws. */
export async function loadLivingMap(options: LoadOptions = {}): Promise<LivingMapPayload> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const token = options.token ?? process.env.GITHUB_PAT;
  const now = options.now ?? Date.now;
  const discovery = options.discovery ?? process.env.LIVING_MAP_DISCOVERY === "on";
  const none: LivingMapPayload = { meta: EMPTY_META, agents: [], source: "unavailable", manifests_read: 0, manifests_unreadable: 0, discovery };
  if (!token) return none;

  const [map, board] = await Promise.all([fetchMap(token, fetchImpl), (options.board ?? defaultBoard)().catch(() => null)]);
  const boardRepos = board?.repos ?? null;

  // Which repos to read: those the board says have an agent.yaml in the root; where the board cannot tell (or is not
  // there), the repos the map says are read from their own file.
  const mapBySlug = new Map((map?.agents ?? []).map((a) => [slugOf(a.repo), a]));
  const wanted = new Map<string, { name: string; pushedAt: string | null }>();
  const onBoard = new Set<string>();
  for (const r of boardRepos ?? []) {
    onBoard.add(r.name.toLowerCase());
    const hasFile = r.checks["agent-yaml"];
    const mapAgent = mapBySlug.get(slugOf(`${ORG}/${r.name}`));
    if (!discovery && !mapAgent) continue; // a repo the public map does not list is read only when discovery is on
    if (hasFile === true || (hasFile == null && mapAgent?.source_kind === "repo")) wanted.set(r.name.toLowerCase(), { name: r.name, pushedAt: r.pushed_at });
  }
  for (const a of map?.agents ?? []) {
    if (a.source_kind === "repo" && ownerOf(a.repo) === ORG.toLowerCase() && !onBoard.has(nameOf(a.repo).toLowerCase())) {
      // a repo the board does not list (no board at all, or archived): read it only when there is no board to ask
      if (!boardRepos) wanted.set(nameOf(a.repo).toLowerCase(), { name: nameOf(a.repo), pushedAt: null });
    }
  }

  const entries = [...wanted.values()];
  const results = await mapLimited(entries, CONCURRENCY, (e) => readOnce(e.name, e.pushedAt, token, fetchImpl, now));
  const reads = new Map(entries.map((e, i) => [e.name.toLowerCase(), results[i]]));

  const agents: LivingMapAgent[] = [];
  const placed = new Set<string>();
  for (const a of map?.agents ?? []) {
    const read = ownerOf(a.repo) === ORG.toLowerCase() ? reads.get(nameOf(a.repo).toLowerCase()) : undefined;
    agents.push(mergeAgent(a.repo, a, read?.manifest ?? null, read?.status ?? "absent", read?.note ?? null));
    if (read) placed.add(nameOf(a.repo).toLowerCase());
  }
  // an agent.yaml in a repo the map does not know yet: shown straight away, as long as it is a real manifest
  for (const e of entries) {
    const read = reads.get(e.name.toLowerCase());
    if (!discovery || !read || placed.has(e.name.toLowerCase()) || read.status !== "read") continue;
    agents.push(mergeAgent(`${ORG}/${e.name}`, undefined, read.manifest, "read"));
  }

  agents.sort((a, b) => slugOf(a.repo).localeCompare(slugOf(b.repo)));
  const statuses = results.map((r) => r.status);
  return {
    meta: map?.meta ?? EMPTY_META,
    agents: linkUsedBy(agents),
    source: map ? "live" : agents.length ? "repos-only" : "unavailable",
    manifests_read: statuses.filter((s) => s === "read").length,
    manifests_unreadable: statuses.filter((s) => s === "unreadable").length,
    discovery,
  };
}

/** For tests: forget what was read. */
export function resetLivingMapMemo(): void {
  kept.clear();
}
