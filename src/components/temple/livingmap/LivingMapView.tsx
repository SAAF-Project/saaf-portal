import { useMemo, useRef, useState, type CSSProperties } from "react";
import { UNKNOWN_COLOR } from "../colors";
import { useLegendHeight } from "../legend";
import { STAGES } from "../stages";
import type { Focus, ProgressData } from "../types";
import { ViewReady } from "../ViewReady";
import type { VisualProps } from "../views";
import { AgentSections } from "./AgentSections";
import { columnsFor, FLAGS, focusKey, isFiltering, matchesAgent, NO_FILTER, selectedAgent, summarise, toggle, type AgentFilter } from "./board";
import { shortRepo, whenUtc } from "./format";
import { agentKey, joinPlansAndAgents } from "./join";
import type { LivingMapAgent, LivingMapPayload } from "./types";
import { useLivingMap } from "./useLivingMap";
import "./livingmap.css";

/**
 * The Living Map view of SAAF Visualised: every agent of the Living Map in the part of the project it belongs to, with
 * everything its agent.yaml says. The agents come from one extra read-only source, /api/living-map (the public map joined
 * with each agent's own file, for signed-in members), through its own hook. The plans come from the shared engine and are
 * joined on the repo name. A click on an agent that has a plan opens that plan in the side panel, where the agent.yaml
 * sections are part of the plan; an agent without a plan gets the same sections docked under the board. The view never
 * writes data.
 */

const stageColor = (maturity: string | null) => STAGES.find((s) => s.key === maturity)?.color ?? UNKNOWN_COLOR;

interface BoardProps {
  payload: LivingMapPayload | null;
  loaded: boolean;
  data: ProgressData;
  focus: Focus;
  onFocus: (f: Focus) => void;
  panelOpen?: boolean;
  onReady?: () => void;
}

/** The board itself: no data fetching, so it can be drawn from any payload. */
export function LivingMapBoard({ payload, loaded, data, focus, onFocus, panelOpen = true, onReady }: BoardProps) {
  const root = useRef<HTMLDivElement>(null);
  const legend = useLegendHeight(root);
  const [filter, setFilter] = useState<AgentFilter>(NO_FILTER);
  const [picked, setPicked] = useState<{ repo: string; at: string } | null>(null);

  const agents = useMemo(() => payload?.agents ?? [], [payload]);
  const join = useMemo(() => joinPlansAndAgents(data.plans, agents), [data.plans, agents]);
  const byRepo = useMemo(() => new Map(agents.map((a) => [agentKey(a), a])), [agents]);
  const islands = useMemo(() => new Map([...(payload?.meta.islands ?? []).map((i) => [i.id, i.label] as const), ...data.parts.map((p) => [p.id, p.name] as const)]), [payload, data.parts]);
  const islandLabel = (id: string | null) => (id ? (islands.get(id) ?? id) : "not stated");

  const columns = useMemo(() => columnsFor(agents, data.parts), [agents, data.parts]);
  const mismatched = (a: LivingMapAgent) => join.mismatches.has(agentKey(a));
  const shown = (a: LivingMapAgent) => matchesAgent(a, filter, mismatched(a));
  const selected = selectedAgent(picked, focus, join.agentsOf);
  const selectedAgentRecord = selected ? byRepo.get(selected) : undefined;
  const summary = summarise(agents, join.planOf.size);

  const close = () => {
    setPicked(null);
    if (focus.level === "plan") onFocus({ level: "project" });
  };
  const pick = (agent: LivingMapAgent) => {
    if (agentKey(agent) === selected) return close();
    const plan = join.planOf.get(agentKey(agent));
    if (!plan) return setPicked({ repo: agent.repo, at: focusKey(focus) });
    setPicked({ repo: agent.repo, at: `plan/${plan.slug}` });
    onFocus({ level: "plan", slug: plan.slug });
  };
  // a link to another agent in the detail opens that agent the same way a click on its card does
  const pickByRepo = (repo: string) => {
    const agent = byRepo.get(repo.toLowerCase());
    if (agent) pick(agent);
  };

  const style = legend === null ? undefined : ({ "--lm-legend": `${legend}px` } as CSSProperties);
  const built = whenUtc(payload?.meta.generated_at ?? null);
  const nothing = loaded && agents.length === 0;

  return (
    <div ref={root} className={panelOpen ? "lm-view panel-open" : "lm-view"} style={style}>
      <div className="lm-body">
        <header className="lm-head">
          <p className="lm-line">
            <span className="lm-part">{summary.agents} agents</span>
            <span className="lm-sep"> · </span>
            <span className="lm-part">{summary.confirmed} confirmed</span>
            <span className="lm-sep"> · </span>
            <span className="lm-part">{summary.onPlan} on a plan</span>
          </p>
          <p className="lm-notes">
            {!loaded && "Loading the Living Map…"}
            {loaded && payload?.source === "live" && <>The public map was built {built ?? "at an unknown time"}; each agent.yaml is read live, so the file wins where they differ.</>}
            {loaded && payload?.source === "repos-only" && "The public Living Map could not be read. Only agents with their own agent.yaml are shown."}
            {nothing && payload?.source !== "repos-only" && "No Living Map data is available right now. The server could not read it from GitHub."}
            {loaded && !payload && "The Living Map data could not be loaded."}
            {payload && payload.manifests_unreadable > 0 && ` ${payload.manifests_unreadable} agent.yaml could not be read; their public data is shown.`}
          </p>
        </header>

        {agents.length > 0 && (
          <div className="lm-filters" role="group" aria-label="Filter the agents">
            <input className="lm-search" type="search" placeholder="Search agents" aria-label="Search agents" value={filter.text} onChange={(e) => setFilter({ ...filter, text: e.target.value })} />
            {STAGES.filter((s) => ["building", "ready", "tested", "improving"].includes(s.key)).map((s) => (
              <button key={s.key} className="lm-chip" aria-pressed={filter.maturity.includes(s.key)} title={s.hint} onClick={() => setFilter({ ...filter, maturity: toggle(filter.maturity, s.key) })}>
                <i style={{ background: s.color }} /> {s.label}
              </button>
            ))}
            {FLAGS.map((f) => (
              <button key={f.id} className="lm-chip" aria-pressed={filter.flags.includes(f.id)} title={f.hint} onClick={() => setFilter({ ...filter, flags: toggle(filter.flags, f.id) })}>
                {f.label}
              </button>
            ))}
            {isFiltering(filter) && <button className="lm-chip lm-clear" onClick={() => setFilter(NO_FILTER)}>Clear</button>}
          </div>
        )}

        <div className="lm-scroll">
          <div className="lm-cols">
            {columns.map((col) => {
              const visible = col.agents.filter(shown);
              return (
                <section key={col.id} className="lm-col" aria-label={col.title}>
                  <h2>{col.title} <span className="lm-count">{isFiltering(filter) ? `${visible.length} of ${col.agents.length}` : col.agents.length}</span></h2>
                  {col.agents.length === 0 && <p className="lm-empty">No agents here yet.</p>}
                  {visible.map((a) => {
                    const plan = join.planOf.get(agentKey(a));
                    const on = agentKey(a) === selected;
                    return (
                      <button key={a.repo} className="lm-card" aria-pressed={on} data-ghost={a.status === "unmapped" ? "" : undefined} style={{ "--lm-stage": stageColor(a.maturity) } as CSSProperties} onClick={() => pick(a)}>
                        <span className="lm-name">{a.name}</span>
                        <span className="lm-repo">{shortRepo(a.repo)}</span>
                        <span className="lm-badges">
                          {a.status === "unmapped" ? <span className="lm-badge" data-kind="warn">not mapped</span> : null}
                          {a.status !== "unmapped" && !a.confirmed && <span className="lm-badge" data-kind="warn">{a.source_kind === "seed" ? "seed" : "unconfirmed"}</span>}
                          {a.warnings.length > 0 && a.status !== "unmapped" && <span className="lm-badge" title={a.warnings.join("; ")}>{a.warnings.length} {a.warnings.length === 1 ? "check" : "checks"}</span>}
                          {(a.open_slots ?? 0) > 0 && <span className="lm-badge">{a.open_slots} open</span>}
                          {(a.differences.length > 0 || mismatched(a)) && <span className="lm-badge" data-kind="diff" title="The plan, the public map and the agent.yaml do not all say the same">differs</span>}
                          {plan && <span className="lm-badge" data-kind="plan" title={`On the plan: ${plan.title}`}>plan</span>}
                        </span>
                      </button>
                    );
                  })}
                  {col.agents.length > 0 && visible.length === 0 && <p className="lm-empty">None match the filters.</p>}
                </section>
              );
            })}
          </div>
        </div>

        {/* an agent without a plan: its agent.yaml docked under the board; with a plan the side panel shows it */}
        {selectedAgentRecord && !join.planOf.has(agentKey(selectedAgentRecord)) && (
          <aside className="lm-detail" aria-label={`${selectedAgentRecord.name}: agent.yaml`}>
            <div className="lm-detail-head">
              <h2>{selectedAgentRecord.name}</h2>
              <button className="lm-close" onClick={close} aria-label="Close">×</button>
            </div>
            <div className="lm-sections">
              <AgentSections agent={selectedAgentRecord} mapDate={payload?.meta.generated_at ?? null} islandLabel={islandLabel} byRepo={byRepo} onOpenAgent={pickByRepo} />
            </div>
          </aside>
        )}
      </div>
      {/* ready once the first answer (or its failure) is on screen, so a tour never starts on an empty board */}
      {loaded && <ViewReady onReady={onReady} />}
    </div>
  );
}

export function LivingMapView({ data, focus, onFocus, panelOpen = true, onReady }: VisualProps) {
  const { payload, loaded } = useLivingMap();
  return <LivingMapBoard payload={payload} loaded={loaded} data={data} focus={focus} onFocus={onFocus} panelOpen={panelOpen} onReady={onReady} />;
}
