import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type { RepoStandards } from "../../../lib/repo-standards";
import { UNKNOWN_COLOR } from "../colors";
import { GlyphIcon } from "../GlyphIcon";
import { useLegendHeight } from "../legend";
import type { PanelOverride } from "../panelContent";
import { STAGES } from "../stages";
import { useStandards } from "../standards/useStandards";
import type { Focus, ProgressData } from "../types";
import { ViewReady } from "../ViewReady";
import type { VisualProps } from "../views";
import { agentTags, columnsFor, DEFAULT_LAYERS, FLAGS, isFiltering, NO_FILTER, pickItem, selectedItemId, shownItem, toggle, type AgentFilter, type Column, type Layers, type Picked } from "./board";
import { panelContentFor } from "./Detail";
import { shortRepo, whenUtc } from "./format";
import { buildItems, coverage, layerCounts, type AgentItem, type BoardItem, type PlanItem, type RepoItem } from "./items";
import { islandLabeller } from "./panel";
import type { LivingMapPayload } from "./types";
import { useLivingMap } from "./useLivingMap";
import "./livingmap.css";

/**
 * The Living Map view of SAAF Visualised: the complete overview. Agents (with everything their agent.yaml says), the
 * repos of the organisation that are not agents yet, and the plans that have no repo, in the part of the project they
 * belong to. Agents are shown at first; repos and plans are switched on with their chips. Everything is merged on the
 * repo name, so a plan on an agent's repo is part of that agent's card and nothing appears twice.
 *
 * The agents come from /api/living-map (the public map joined with each agent's own file, for signed-in members) and the
 * repos from /api/standards, each through its own hook; the plans come from the shared engine. A click puts the item in
 * the shared side panel, so details always open in the same place. The view never writes data.
 */

const stageColor = (maturity: string | null) => STAGES.find((s) => s.key === maturity)?.color ?? UNKNOWN_COLOR;

const REPO_TAG = { missing: "no agent.yaml yet", unusable: "agent.yaml not usable", unlisted: "not on the public map", unknown: "could not be checked" } as const;
const PLAN_TAG: Record<string, string> = { missing: "no repo yet", "not-needed": "no repo needed", "main-repo": "code in the main repo", dedicated: "repo not on the board", duplicate: "repos not on the board" };

interface BoardProps {
  payload: LivingMapPayload | null;
  /** The repos of the organisation (the standards board); null while there is no answer. */
  repos: RepoStandards[] | null;
  loaded: boolean;
  data: ProgressData;
  focus: Focus;
  onFocus: (f: Focus) => void;
  panelOpen?: boolean;
  onReady?: () => void;
  setPanelContent?: (content: PanelOverride | null) => void;
  initialLayers?: Layers;
}

function emptyText(col: Column, layers: Layers, filtering: boolean): string {
  if (filtering) return "None match the search and filters.";
  const hidden: string[] = [];
  const say = (n: number, one: string, many: string) => n > 0 && hidden.push(`${n} ${n === 1 ? one : many}`);
  say(col.hidden.agents, "agent", "agents");
  say(col.hidden.repos, "repo", "repos");
  say(col.hidden.plans, "plan", "plans");
  const base = layers.agents ? "No agent here yet." : "Nothing to show with these layers.";
  return hidden.length ? `${base} Switched off: ${hidden.join(" and ")}.` : base;
}

/** The board itself: no data fetching, so it can be drawn from any payload. */
/** The public Living Map (what its build read and checked). This view is a different thing: each agent.yaml read live. */
export const PUBLIC_LIVING_MAP_URL = "https://saaf-project.github.io/saaf-living-map/";

export function LivingMapBoard({ payload, repos, loaded, data, focus, onFocus, panelOpen = true, onReady, setPanelContent, initialLayers = DEFAULT_LAYERS }: BoardProps) {
  const root = useRef<HTMLDivElement>(null);
  const legend = useLegendHeight(root);
  const [filter, setFilter] = useState<AgentFilter>(NO_FILTER);
  const [layers, setLayers] = useState<Layers>(initialLayers);
  const [picked, setPicked] = useState<Picked>(null);

  const agents = useMemo(() => payload?.agents ?? [], [payload]);
  const partIds = useMemo(() => new Set(data.parts.filter((p) => p.kind !== "annex" && p.kind !== "quarry").map((p) => p.id)), [data.parts]);
  const { items } = useMemo(() => buildItems(agents, repos, data.plans, partIds, payload?.discovery !== false), [agents, repos, data.plans, partIds, payload?.discovery]);
  const unlistedCount = useMemo(() => items.filter((i) => i.kind === "repo" && i.agentYaml === "unlisted").length, [items]);
  const byRepo = useMemo(() => new Map(agents.map((a) => [a.repo.toLowerCase(), a])), [agents]);
  const islandLabel = useMemo(() => islandLabeller(payload, data.parts), [payload, data.parts]);
  const columns = useMemo(() => columnsFor(items, data.parts, layers, filter), [items, data.parts, layers, filter]);
  const counts = useMemo(() => layerCounts(items), [items]);
  const cov = useMemo(() => coverage(agents, repos, data.plans), [agents, repos, data.plans]);
  const filtering = isFiltering(filter);

  // The highlighted item follows the engine (a plan opened from elsewhere); the panel shows an item only after a click.
  const highlighted = selectedItemId(picked, focus, items);
  const shown = shownItem(picked, focus, items);

  // What the panel shows changes only when the clicked item (or the data) does, because the engine's onFocus is stable.
  const close = useCallback(() => setPicked(null), []);
  const openPlan = useCallback(
    (slug: string) => {
      setPicked(null);
      onFocus({ level: "plan", slug });
    },
    [onFocus],
  );
  const openAgent = useCallback(
    (repo: string) => {
      const next = items.find((i) => i.id === `agent:${repo.toLowerCase()}`);
      if (next) setPicked({ id: next.id, at: "project" });
    },
    [items],
  );
  const content = useMemo<PanelOverride | null>(
    () => (shown ? panelContentFor(shown, { mapDate: payload?.meta.generated_at ?? null, islandLabel, byRepo, close, openPlan, openAgent }) : null),
    [shown, payload, islandLabel, byRepo, close, openPlan, openAgent],
  );
  useEffect(() => {
    setPanelContent?.(content);
  }, [content, setPanelContent]);
  useEffect(() => () => setPanelContent?.(null), [setPanelContent]);

  const pick = (item: BoardItem) => {
    const next = pickItem(item.id, highlighted, focus);
    if (next.focus) onFocus(next.focus); // one selection at a time: an open plan in the engine makes way for the item
    setPicked(next.picked);
  };

  const style = legend === null ? undefined : ({ "--lm-legend": `${legend}px` } as CSSProperties);
  const built = whenUtc(payload?.meta.generated_at ?? null);
  const nothing = loaded && agents.length === 0 && !repos;
  const visibleCount = columns.reduce((n, c) => n + c.agents.length + c.repos.length + c.plans.length, 0);

  const agentCard = (item: AgentItem) => {
    const tags = agentTags(item.agent, item.mismatches.length > 0);
    const on = item.id === highlighted;
    const stage = STAGES.find((s) => s.key === item.agent.maturity);
    const shown = tags.slice(0, 2);
    return (
      <button key={item.id} className="lm-card" aria-pressed={on} aria-label={[item.agent.name, "agent", stage?.label, ...tags.map((t) => t.text)].filter(Boolean).join(", ")} data-ghost={item.agent.status === "unmapped" ? "" : undefined} style={{ "--lm-stage": stageColor(item.agent.maturity) } as CSSProperties} title={tags.map((t) => t.text).join(" · ") || undefined} onClick={() => pick(item)}>
        <span className="lm-name">{item.agent.name}</span>
        <span className="lm-repo">{shortRepo(item.agent.repo)}</span>
        {(stage || shown.length > 0) && (
          <span className="lm-badges">
            {stage && <span className="lm-stage" title={stage.hint}><i style={{ background: stage.color }} />{stage.label}</span>}
            {shown.map((t) => <span key={t.text} className="lm-badge" data-kind={t.kind}>{t.text}</span>)}
            {tags.length > 2 && <span className="lm-more">+{tags.length - 2}</span>}
          </span>
        )}
      </button>
    );
  };

  const repoRow = (item: RepoItem) => (
    <li key={item.id}>
      <button className="lm-row" data-kind="repo" aria-pressed={item.id === highlighted} aria-label={`${item.title}, repository, ${REPO_TAG[item.agentYaml]}`} onClick={() => pick(item)}>
        <span className="lm-kind">repo</span>
        <span className="lm-rname" title={item.title}>{item.title}</span>
        <span className="lm-meta"><span className="lm-tag" data-kind="repo">{REPO_TAG[item.agentYaml]}</span></span>
      </button>
    </li>
  );

  const planRow = (item: PlanItem) => {
    const stage = STAGES[item.plan.stage] ?? STAGES[0];
    const tag = PLAN_TAG[item.plan.repo_status] ?? "";
    return (
      <li key={item.id}>
        <button className="lm-row" data-kind="plan" aria-pressed={item.id === highlighted} aria-label={`${item.title}, plan, ${stage.label}${tag ? `, ${tag}` : ""}`} onClick={() => pick(item)}>
          <span className="lm-glyph" aria-hidden="true"><GlyphIcon kind={item.plan.kind} /></span>
          <span className="lm-rname" title={item.title}>{item.title}</span>
          <span className="lm-meta">
            <span className="lm-stage" title={stage.hint}><i style={{ background: stage.color }} />{stage.label}</span>
            {tag && <span className="lm-tag" data-kind="plan">{tag}</span>}
          </span>
        </button>
      </li>
    );
  };

  return (
    <div ref={root} className={panelOpen ? "lm-view panel-open" : "lm-view"} style={style}>
      <div className="lm-body">
        <header className="lm-head">
          <p className="lm-line">
            {cov.repos && <span className="lm-part"><b>{cov.repos.withAgentYaml}</b> of {cov.repos.total} repos have an agent.yaml</span>}
            {cov.repos && <span className="lm-sep"> · </span>}
            <span className="lm-part"><b>{cov.plans.withCode}</b> of {cov.plans.total} plans have code</span>
            <span className="lm-sep"> · </span>
            <span className="lm-part"><b>{cov.agents.confirmed}</b> of {cov.agents.total} agents confirmed</span>
          </p>
          <p className="lm-notes">
            {!loaded && "Loading the agents…"}
            {loaded && payload?.source === "live" && <>The public Living Map was last rebuilt {built ?? "at an unknown time"}. This view reads each agent.yaml live, so it can be newer, and the file wins where they differ.</>}
            {loaded && payload?.source === "repos-only" && "The public Living Map could not be read. Only agents with their own agent.yaml are shown."}
            {nothing && payload?.source !== "repos-only" && "No agent data is available right now. The server could not read it from GitHub."}
            {loaded && !payload && "The agent data could not be loaded."}
            {loaded && payload && !repos && " The list of repos is not available right now."}
            {payload && payload.manifests_unreadable > 0 && ` ${payload.manifests_unreadable} agent.yaml could not be read; their public data is shown.`}
            {" "}
            <a className="lm-publink" href={PUBLIC_LIVING_MAP_URL} target="_blank" rel="noreferrer">Open the public Living Map ↗</a>
          </p>
          {loaded && unlistedCount > 0 && (
            <p className="lm-notes">
              {unlistedCount} of the repos with an agent.yaml are not on the public Living Map yet, so they are not shown as agents here. Switch on Repos to see them.
            </p>
          )}
          <p className="lm-notes">
            agent.yaml is the file where an agent describes itself. Confirmed means its owners say they have checked its part and maturity; nothing here verifies that.
          </p>
        </header>

        {(agents.length > 0 || (repos?.length ?? 0) > 0) && (
          <div className="lm-filters">
            <div className="lm-layers" role="group" aria-label="What to show">
              {(["agents", "repos", "plans"] as const).map((layer) => (
                <button key={layer} className="lm-chip lm-layer" aria-pressed={layers[layer]} title={layer === "agents" ? "Agents (repos with an agent.yaml of their own)" : layer === "repos" ? "Repos of the organisation that are not agents yet" : "Plans that have no repo yet"} onClick={() => setLayers({ ...layers, [layer]: !layers[layer] })}>
                  {layer === "agents" ? "Agents" : layer === "repos" ? "Repos" : "Plans"} <span className="lm-n">{counts[layer]}</span>
                </button>
              ))}
            </div>
            <input className="lm-search" type="search" placeholder="Search" aria-label="Search agents, repos and plans" value={filter.text} onChange={(e) => setFilter({ ...filter, text: e.target.value })} />
            <div role="group" aria-label="Filter the agents" className="lm-agentfilters">
              <span className="lm-n">Filter agents:</span>
              {STAGES.filter((s) => ["building", "ready", "tested", "improving"].includes(s.key)).map((s) => (
                <button key={s.key} className="lm-chip" aria-pressed={filter.maturity.includes(s.key)} title={`${s.hint} (agents only)`} onClick={() => setFilter({ ...filter, maturity: toggle(filter.maturity, s.key) })}>
                  <i style={{ background: s.color }} /> {s.label}
                </button>
              ))}
              {FLAGS.map((f) => (
                <button key={f.id} className="lm-chip" aria-pressed={filter.flags.includes(f.id)} title={`${f.hint} (agents only)`} onClick={() => setFilter({ ...filter, flags: toggle(filter.flags, f.id) })}>
                  {f.label}
                </button>
              ))}
            </div>
            {filtering && <button className="lm-chip lm-clear" onClick={() => setFilter(NO_FILTER)}>Clear</button>}
          </div>
        )}
        <p className="lm-sr" role="status" aria-live="polite">{loaded ? `${visibleCount} items shown` : ""}</p>

        <div className="lm-scroll">
          <div className="lm-cols">
            {columns.map((col) => {
              const n = col.agents.length + col.repos.length + col.plans.length;
              return (
                <section key={col.id} className="lm-col" aria-label={col.title}>
                  <h2>{col.title} <span className="lm-count">{filtering ? `${n} of ${col.total}` : n}</span></h2>
                  {col.agents.map(agentCard)}
                  {col.repos.length > 0 && (
                    <>
                      <h3 className="lm-group">Repos without an agent.yaml · {col.repos.length}</h3>
                      <ul className="lm-rows">{col.repos.map(repoRow)}</ul>
                    </>
                  )}
                  {col.plans.length > 0 && (
                    <>
                      <h3 className="lm-group">Plans without an agent · {col.plans.length}</h3>
                      <ul className="lm-rows">{col.plans.map(planRow)}</ul>
                    </>
                  )}
                  {n === 0 && <p className="lm-empty">{emptyText(col, layers, filtering)}</p>}
                </section>
              );
            })}
          </div>
        </div>
      </div>
      {/* ready once the first answers (or their failure) are on screen, so a tour never starts on an empty board */}
      {loaded && <ViewReady onReady={onReady} />}
    </div>
  );
}

export function LivingMapView({ data, focus, onFocus, panelOpen = true, onReady, setPanelContent }: VisualProps) {
  const { payload, loaded } = useLivingMap();
  const standards = useStandards();
  return <LivingMapBoard payload={payload} repos={standards.payload?.repos ?? null} loaded={loaded && standards.loaded} data={data} focus={focus} onFocus={onFocus} panelOpen={panelOpen} onReady={onReady} setPanelContent={setPanelContent} />;
}
