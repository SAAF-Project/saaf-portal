import { beforeEach, describe, expect, it } from "vitest";
import { loadLivingMap, parseManifestText, resetLivingMapMemo } from "./living-map";
import type { StandardsPayload } from "./repo-standards";

// All repos, agents and texts here are synthetic.

const ALPHA = `name: Agent Alpha
repo: SAAF-Project/alpha
island: planning
maturity: ready
confirmed: true
description: Alpha does one thing.
depends_on: [SAAF-Project/beta]
mandate:
  purpose: Alpha purpose.
  allowed_tools: [read]
  forbidden_actions:
    - action: change_own_config
      rationale: Pull request only.
  trusted_inputs: [input]
  human_approval_required_for: [publishing]
  evidence_policy: cite_only_given_context
`;
const DELTA = "name: Delta\nisland: reporting\nmaturity: building\n";
const TEMPLATE = 'name: "[Agent name]"\nrepo: SAAF-Project/[repo-name]\ndescription: "[One sentence.]"\n';

const MAP = {
  schema_version: 1,
  generated_at: "2026-11-29T22:19:42+00:00",
  islands: [{ id: "planning", label: "Planning" }],
  maturity_levels: [{ key: "building", label: "Building" }],
  summary: { agents: 3 },
  agents: [
    { repo: "SAAF-Project/alpha", name: "Agent Alpha", island: "planning", maturity: "building", description: "Old.", confirmed: false, source_kind: "repo", status: "mapped", warnings: [], has_mandate: true },
    { repo: "SAAF-Project/beta", name: "Beta", island: "collection", maturity: "ready", confirmed: false, source_kind: "seed", status: "mapped", warnings: ["no mandate block"], has_mandate: false },
    { repo: "SAAF-Project/ghost", name: "ghost", status: "unmapped", warnings: ["referenced as a dependency but not in repos.txt"], confirmed: false, has_mandate: false },
    { repo: "elsewhere/outsider", name: "Outsider", source_kind: "repo", status: "mapped", confirmed: true, warnings: [], has_mandate: false },
  ],
};

type Files = Record<string, string | number>;

function fakeGitHub(files: Files) {
  const calls: { url: string; auth: string | null; cache: string | undefined }[] = [];
  const fetchImpl = (async (url: string, init?: RequestInit) => {
    const headers = (init?.headers ?? {}) as Record<string, string>;
    calls.push({ url, auth: headers.Authorization ?? null, cache: init?.cache });
    const m = /\/repos\/SAAF-Project\/([^/]+)\/contents\/(map\.json|agent\.yaml)$/.exec(url);
    if (!m) return new Response("not found", { status: 404 });
    const key = m[2] === "map.json" ? "map.json" : m[1];
    const entry = files[key];
    if (typeof entry === "number") return new Response("error", { status: entry });
    if (entry === undefined) return new Response("not found", { status: 404 });
    return new Response(entry, { status: 200 });
  }) as unknown as typeof fetch;
  return { fetchImpl, calls, yamlCalls: () => calls.filter((c) => c.url.endsWith("/agent.yaml")).map((c) => c.url.split("/")[5]) };
}

type BoardRepo = { name: string; pushed_at: string; yaml: boolean | null };
const board = (repos: BoardRepo[]) => async (): Promise<StandardsPayload> => ({
  checked_at: "2026-11-30T10:00:00Z",
  stale: false,
  ttl_seconds: 60,
  archived: 0,
  repos: repos.map((r) => ({ name: r.name, url: `https://github.com/SAAF-Project/${r.name}`, private: false, pushed_at: r.pushed_at, checks: { "agent-yaml": r.yaml } })),
});

const REPOS: BoardRepo[] = [
  { name: "alpha", pushed_at: "p1", yaml: true },
  { name: "beta", pushed_at: "p1", yaml: false },
  { name: "delta", pushed_at: "p1", yaml: true },
  { name: "template", pushed_at: "p1", yaml: true },
  { name: "plain", pushed_at: "p1", yaml: false },
];
const FILES: Files = { "map.json": JSON.stringify(MAP), alpha: ALPHA, delta: DELTA, template: TEMPLATE };

beforeEach(() => resetLivingMapMemo());

describe("loadLivingMap", () => {
  it("does nothing without a token", async () => {
    const gh = fakeGitHub(FILES);
    const out = await loadLivingMap({ fetchImpl: gh.fetchImpl, token: "", board: board(REPOS), discovery: true });
    expect(out).toMatchObject({ source: "unavailable", agents: [], manifests_read: 0 });
    expect(gh.calls).toEqual([]);
  });

  it("joins the public map with the live files, and finds agents the map does not know yet", async () => {
    const gh = fakeGitHub(FILES);
    const out = await loadLivingMap({ fetchImpl: gh.fetchImpl, token: "t0ken", board: board(REPOS), discovery: true });
    expect(out.source).toBe("live");
    expect(out.meta.generated_at).toBe("2026-11-29T22:19:42+00:00");
    // the template is not an agent, the plain repo has no agent.yaml; the ghost and the outsider come from the map
    expect(out.agents.map((a) => a.repo)).toEqual(["elsewhere/outsider", "SAAF-Project/alpha", "SAAF-Project/beta", "SAAF-Project/delta", "SAAF-Project/ghost"]);
    const byName = Object.fromEntries(out.agents.map((a) => [a.repo.split("/")[1], a]));

    expect(byName.alpha).toMatchObject({ manifest_status: "read", confirmed: true, description: "Alpha does one thing.", maturity: "ready", has_mandate: true });
    expect(byName.alpha.manifest?.mandate?.forbidden_actions).toEqual([{ action: "change_own_config", rationale: "Pull request only." }]);
    expect(byName.alpha.differences.map((d) => d.field).sort()).toEqual(["confirmed", "depends_on", "description", "maturity"]);
    expect(byName.beta).toMatchObject({ manifest_status: "absent", source_kind: "seed", confirmed: false, manifest: null });
    expect(byName.beta.used_by).toEqual(["SAAF-Project/alpha"]); // worked out from the live depends_on
    expect(byName.delta).toMatchObject({ manifest_status: "read", source_kind: "repo", island: "reporting", has_mandate: null });
    expect(byName.ghost.status).toBe("unmapped");
    expect(byName.outsider.manifest_status).toBe("absent"); // another owner: the board does not cover it, so it is not read
    expect(out).toMatchObject({ manifests_read: 2, manifests_unreadable: 0 });
  });

  it("with discovery off, reads and shows only repos the public map lists", async () => {
    const gh = fakeGitHub(FILES);
    const out = await loadLivingMap({ fetchImpl: gh.fetchImpl, token: "t0ken", board: board(REPOS), discovery: false });
    expect(out.discovery).toBe(false); // the view uses this to say why such a repo is not shown as an agent
    expect(gh.yamlCalls()).toEqual(["alpha"]); // delta and the template are on the board with an agent.yaml but not on the map
    expect(out.agents.map((a) => a.repo)).toEqual(["elsewhere/outsider", "SAAF-Project/alpha", "SAAF-Project/beta", "SAAF-Project/ghost"]);
    expect(out.agents.find((a) => a.repo.endsWith("/alpha"))).toMatchObject({ manifest_status: "read", description: "Alpha does one thing." }); // the live file still wins for a listed repo
  });

  it("takes the switch from LIVING_MAP_DISCOVERY, off unless it says on", async () => {
    const run = async (value: string | undefined) => {
      resetLivingMapMemo();
      if (value === undefined) delete process.env.LIVING_MAP_DISCOVERY;
      else process.env.LIVING_MAP_DISCOVERY = value;
      const out = await loadLivingMap({ fetchImpl: fakeGitHub(FILES).fetchImpl, token: "t0ken", board: board(REPOS) });
      return out.agents.some((a) => a.repo.endsWith("/delta"));
    };
    const before = process.env.LIVING_MAP_DISCOVERY;
    try {
      expect(await run(undefined)).toBe(false);
      expect(await run("true")).toBe(false);
      expect(await run("on")).toBe(true);
    } finally {
      if (before === undefined) delete process.env.LIVING_MAP_DISCOVERY;
      else process.env.LIVING_MAP_DISCOVERY = before;
    }
  });

  it("reads only the repos the board says have an agent.yaml, with the token and past Next's cache", async () => {
    const gh = fakeGitHub(FILES);
    await loadLivingMap({ fetchImpl: gh.fetchImpl, token: "t0ken", board: board(REPOS), discovery: true });
    expect(gh.yamlCalls().sort()).toEqual(["alpha", "delta", "template"]);
    expect(gh.calls.every((c) => c.auth === "Bearer t0ken")).toBe(true);
    expect(gh.calls.filter((c) => c.url.endsWith("/agent.yaml")).every((c) => c.cache === "no-store")).toBe(true);
  });

  it("reads a file again only when its repo was pushed to", async () => {
    const gh = fakeGitHub(FILES);
    const first = { fetchImpl: gh.fetchImpl, token: "t0ken", board: board(REPOS), discovery: true };
    await loadLivingMap(first);
    await loadLivingMap(first);
    expect(gh.yamlCalls().length).toBe(3);
    await loadLivingMap({ ...first, board: board(REPOS.map((r) => (r.name === "alpha" ? { ...r, pushed_at: "p2" } : r))) });
    expect(gh.yamlCalls().filter((n) => n === "alpha").length).toBe(2);
    expect(gh.yamlCalls().filter((n) => n === "delta").length).toBe(1);
  });

  it("keeps the public data for a repo that cannot be read, and tries again after a minute", async () => {
    const gh = fakeGitHub({ ...FILES, alpha: 500 });
    let t = 0;
    const opts = { fetchImpl: gh.fetchImpl, token: "t0ken", board: board(REPOS), discovery: true, now: () => t };
    const out = await loadLivingMap(opts);
    const alpha = out.agents.find((a) => a.repo.endsWith("/alpha"))!;
    expect(alpha).toMatchObject({ manifest_status: "unreadable", manifest_note: "GitHub answered 500", description: "Old.", manifest: null });
    expect(out).toMatchObject({ manifests_read: 1, manifests_unreadable: 1 });
    t = 30_000;
    await loadLivingMap(opts);
    expect(gh.yamlCalls().filter((n) => n === "alpha").length).toBe(1);
    t = 61_000;
    await loadLivingMap(opts);
    expect(gh.yamlCalls().filter((n) => n === "alpha").length).toBe(2);
  });

  it("shows the agents with their own file when map.json cannot be read", async () => {
    const gh = fakeGitHub({ ...FILES, "map.json": 500 });
    const out = await loadLivingMap({ fetchImpl: gh.fetchImpl, token: "t0ken", board: board(REPOS), discovery: true });
    expect(out.source).toBe("repos-only");
    expect(out.agents.map((a) => a.repo)).toEqual(["SAAF-Project/alpha", "SAAF-Project/delta"]);
    expect(out.agents[0]).toMatchObject({ confirmed: true, warnings: [], has_mandate: null, differences: [] });
  });

  it("is unavailable when nothing can be read at all", async () => {
    const out = await loadLivingMap({ fetchImpl: fakeGitHub({ "map.json": 500 }).fetchImpl, token: "t0ken", board: board([]) });
    expect(out.source).toBe("unavailable");
  });

  it("ignores a map.json of another schema", async () => {
    const gh = fakeGitHub({ ...FILES, "map.json": JSON.stringify({ ...MAP, schema_version: 2 }) });
    const out = await loadLivingMap({ fetchImpl: gh.fetchImpl, token: "t0ken", board: board(REPOS), discovery: true });
    expect(out.source).toBe("repos-only");
  });

  it("falls back to the repos the map reads from their own file when the board is down", async () => {
    const gh = fakeGitHub(FILES);
    const out = await loadLivingMap({ fetchImpl: gh.fetchImpl, token: "t0ken", board: async () => { throw new Error("down"); } });
    expect(gh.yamlCalls()).toEqual(["alpha"]); // the only repo of the organisation the map says is read from its own file
    expect(out.agents.find((a) => a.repo.endsWith("/alpha"))?.manifest_status).toBe("read");
  });

  it("does not read a repo the board could not check unless the map says it has its own file", async () => {
    const gh = fakeGitHub(FILES);
    await loadLivingMap({ fetchImpl: gh.fetchImpl, token: "t0ken", board: board([{ name: "alpha", pushed_at: "p1", yaml: null }, { name: "delta", pushed_at: "p1", yaml: null }]) });
    expect(gh.yamlCalls()).toEqual(["alpha"]);
  });
});

describe("parseManifestText", () => {
  it("reads a real manifest", () => {
    expect(parseManifestText(ALPHA)).toMatchObject({ status: "read", note: null });
  });

  it.each([
    ["anchors and aliases", "a: &x [1, 2]\nb: *x\n", "uses YAML aliases, which are not read"],
    ["a list", "- a\n- b\n", "not a YAML mapping"],
    ["broken YAML", "name: [unclosed\n  island: : :\n", "not valid YAML"],
    ["a placeholder template", TEMPLATE, "still has the template placeholders"],
    ["a huge file", `name: x\ntext: ${"y".repeat(70_000)}\n`, "larger than 64 KB"],
  ])("refuses %s without quoting it", (_label, text, note) => {
    const out = parseManifestText(text);
    expect(out).toEqual({ status: "invalid", manifest: null, note });
  });

  it("never puts the file's own words in the note", () => {
    const secret = "SECRET-PURPOSE-TEXT";
    for (const text of [`name: [${secret}\n`, `- ${secret}\n`, `a: &x ${secret}\nb: *x\n`]) {
      expect(JSON.stringify(parseManifestText(text))).not.toContain(secret);
    }
  });

  it("drops a key that is not on the allowlist, also when YAML makes it a date", () => {
    const out = parseManifestText("name: X\nreviewed_on: 2026-11-24\n");
    expect(out.manifest).not.toBeNull();
    expect(JSON.stringify(out.manifest)).not.toContain("2026-11-24"); // reviewed_on is not on the allowlist
  });
});
