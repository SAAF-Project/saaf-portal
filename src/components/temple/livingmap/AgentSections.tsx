import type { ReactNode } from "react";
import { STAGES } from "../stages";
import { mandateMarkedPrivate, shortRepo, whenUtc } from "./format";
import type { Mismatch, PlanLink } from "./join";
import type { LivingMapAgent } from "./types";
import "./agent-sections.css";

// What agent.yaml says about one agent, as the collapsible sections of the side panel. Used in the Living Map view (for an
// agent without a plan) and in the panel of a plan whose repo is an agent. The mandate is shown here because the server only
// sends it to signed-in members; it is never part of the public map.

export function Sec({ title, meta, open = false, children }: { title: string; meta?: string; open?: boolean; children: ReactNode }) {
  return (
    <details className="sec" open={open}>
      <summary>
        <span className="sec-title">{title}</span>
        {meta && <span className="sec-meta">{meta}</span>}
      </summary>
      <div className="sec-body">{children}</div>
    </details>
  );
}

export const Row = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="lm-row">
    <dt>{label}</dt>
    <dd>{children}</dd>
  </div>
);

const Chips = ({ items }: { items: string[] }) => (items.length ? <span className="chips">{items.map((t) => <span key={t} className="chip">{t}</span>)}</span> : <span className="hint">none</span>);

export interface AgentSectionsProps {
  agent: LivingMapAgent;
  /** When the public map was last rebuilt (its own generated_at). */
  mapDate: string | null;
  islandLabel: (id: string | null) => string;
  plan?: PlanLink;
  mismatches?: Mismatch[];
  /** The other agents by lower-case repo, so a dependency can be opened. */
  byRepo: Map<string, LivingMapAgent>;
  onOpenAgent?: (repo: string) => void;
  onOpenPlan?: (slug: string) => void;
  /** In the panel of a plan the plan is where the reader already is. */
  hidePlan?: boolean;
  /** Which dependencies can be opened; the others are written as plain text. Default: all that are on the map. */
  canOpen?: (repo: string) => boolean;
}

export function AgentSections({ agent, mapDate, islandLabel, plan, mismatches = [], byRepo, onOpenAgent, onOpenPlan, hidePlan = false, canOpen = () => true }: AgentSectionsProps) {
  const stage = STAGES.find((s) => s.key === agent.maturity);
  const m = agent.manifest;
  const mandate = m?.mandate;
  const built = whenUtc(mapDate);
  const link = (repo: string) => {
    const other = byRepo.get(repo.toLowerCase());
    return other && onOpenAgent && canOpen(repo) ? (
      <button key={repo} className="linkish" onClick={() => onOpenAgent(other.repo)}>{other.name}</button>
    ) : (
      <span key={repo}>{other ? other.name : `${shortRepo(repo)} (not on the map)`}</span>
    );
  };
  const joined = (repos: string[]) => (repos.length ? repos.map((r, i) => <span key={r}>{i > 0 && ", "}{link(r)}</span>) : <span className="hint">none</span>);

  const where =
    agent.manifest_status === "read" ? "Read live from the agent's own agent.yaml."
    : agent.manifest_status === "invalid" ? `The agent.yaml was not used: ${agent.manifest_note ?? "it is not a usable manifest"}. The public map's data is shown.`
    : agent.manifest_status === "unreadable" ? `The agent.yaml could not be read (${agent.manifest_note ?? "GitHub did not answer"}). The public map's data is shown.`
    : agent.source_kind === "seed" ? "A seed drafted by the Living Map. The owners have not added an agent.yaml of their own yet."
    : "The agent's own agent.yaml was not read. The public map's data is shown.";

  return (
    <>
      <Sec title="Overview" open>
        {agent.description && <p>{agent.description}</p>}
        <dl className="lm-facts">
          <Row label="Part">{agent.island ? islandLabel(agent.island) : <span className="hint">not stated</span>}</Row>
          <Row label="Maturity">{stage ? <span className="stage-chip" style={{ background: stage.color }}>{stage.label}</span> : agent.maturity ?? <span className="hint">not stated</span>}</Row>
          {agent.category && <Row label="Category">{agent.category}</Row>}
          {agent.language && <Row label="Language">{agent.language}</Row>}
          <Row label="Open slots">{agent.open_slots ?? <span className="hint">not stated</span>}</Row>
          <Row label="Tags"><Chips items={agent.tags} /></Row>
          <Row label="Repository"><a href={`https://github.com/${agent.repo}`} target="_blank" rel="noreferrer">{agent.repo}</a></Row>
        </dl>
      </Sec>

      <Sec title="Status" meta={agent.confirmed ? "confirmed" : "unconfirmed"} open>
        <p>{where}</p>
        <p>
          <strong>{agent.confirmed ? "Confirmed." : "Not confirmed."}</strong>{" "}
          {agent.confirmed_declared === true && "The file says confirmed: true: the owners mark the part and maturity as confirmed. That is their own statement; nothing here verifies it."}
          {agent.confirmed_declared === false && "The file says confirmed: false: the owners have not confirmed the part and maturity yet."}
          {agent.confirmed_declared === undefined && agent.manifest_status === "read" && "The file has no confirmed line; the Living Map counts a repo's own file as confirmed."}
          {agent.manifest_status !== "read" && (agent.confirmed ? "As the public map says: marked confirmed, not independently verified." : "As the public map says: marked unconfirmed.")}
        </p>
        <h4>Checks of the Living Map{built ? ` (public map built ${built})` : ""}</h4>
        {agent.warnings.length === 0 ? <p className="hint">✓ All checks pass.</p> : <ul className="lm-list">{agent.warnings.map((w) => <li key={w}>{w}</li>)}</ul>}
      </Sec>

      {(agent.differences.length > 0 || mismatches.length > 0) && (
        <Sec title="Differences" meta={String(agent.differences.length + mismatches.length)} open>
          {agent.differences.length > 0 && (
            <>
              <p className="hint">The public map is rebuilt about every hour, so it can lag behind the file. The file is what counts.</p>
              <ul className="lm-list">
                {agent.differences.map((d) => (
                  <li key={d.field}><strong>{d.field}:</strong> the map says “{d.map}”, the file says “{d.live}”.</li>
                ))}
              </ul>
            </>
          )}
          {mismatches.length > 0 && (
            <>
              <p className="hint">The plan and the agent.yaml say different things. Neither is wrong by itself; one of them may need updating.</p>
              <ul className="lm-list">
                {mismatches.map((x) => (
                  <li key={x.field}>
                    <strong>{x.field === "island" ? "Part" : "Maturity"}:</strong> agent.yaml says “{x.agent}”, the plan says “{x.plan}”{x.planProposed ? " (its part is only a proposal)" : ""}.
                  </li>
                ))}
              </ul>
            </>
          )}
        </Sec>
      )}

      {!hidePlan && (
      <Sec title="Plan" meta={plan ? "linked" : "none"} open={!!plan}>
        {plan ? (
          <>
            <p>
              {plan.primary ? "The plan's own repo" : "One of the plan's repos"}: <strong>{plan.title}</strong>
              {onOpenPlan && <> · <button className="linkish" onClick={() => onOpenPlan(plan.slug)}>open the plan</button></>}
            </p>
          </>
        ) : (
          <p className="hint">No plan names this repo{m?.plan ? `, but the file says plan: ${m.plan}` : ""}. The match is on the repo name.</p>
        )}
        {plan && m?.plan && m.plan !== plan.slug && <p className="hint">The file says plan: {m.plan}, which is a different plan.</p>}
      </Sec>
      )}

      <Sec title="Dependencies" meta={`${agent.depends_on.length} on · ${agent.used_by.length} by`}>
        <dl className="lm-facts">
          <Row label="Depends on">{joined(agent.depends_on)}</Row>
          <Row label="Used by">{joined(agent.used_by)}</Row>
        </dl>
      </Sec>

      <Sec title="Mandate" meta={mandate ? "declared" : agent.has_mandate === false ? "none valid" : undefined} open={!!mandate}>
        {mandate ? (
          <>
            <p className="hint">
              From the agent&apos;s own agent.yaml. Visible to signed-in SAAF members only; it is not part of the public map.
              {mandateMarkedPrivate(mandate.sharing) && ` The owners wrote sharing: ${mandate.sharing}.`}
            </p>
            <dl className="lm-facts">
              {mandate.purpose && <Row label="Purpose">{mandate.purpose}</Row>}
              <Row label="Allowed tools"><Chips items={mandate.allowed_tools} /></Row>
              <Row label="Trusted inputs"><Chips items={mandate.trusted_inputs} /></Row>
              <Row label="Human approval for"><Chips items={mandate.human_approval_required_for} /></Row>
              {mandate.evidence_policy && <Row label="Evidence policy">{mandate.evidence_policy}</Row>}
              {mandate.max_runtime_minutes !== undefined && <Row label="Max runtime">{mandate.max_runtime_minutes} minutes</Row>}
              {mandate.sharing && <Row label="Sharing">{mandate.sharing}</Row>}
            </dl>
            <h4>Forbidden actions</h4>
            {mandate.forbidden_actions.length === 0 ? (
              <p className="hint">none listed</p>
            ) : (
              <ul className="lm-list">
                {mandate.forbidden_actions.map((f) => (
                  <li key={f.action}><code>{f.action}</code>{f.rationale ? `: ${f.rationale}` : <span className="hint"> (no rationale)</span>}</li>
                ))}
              </ul>
            )}
            <p className="hint">
              {agent.has_mandate === true && "The Living Map's build says this mandate passes every check."}
              {agent.has_mandate === false && "The Living Map's build found issues with this mandate; see the checks under Status."}
              {agent.has_mandate === null && "The public map does not know this agent yet, so its checks are not available."}
            </p>
          </>
        ) : agent.manifest_status === "read" ? (
          <p className="hint">The agent.yaml has no mandate block.</p>
        ) : (
          <p className="hint">
            The mandate was not read.{" "}
            {agent.has_mandate === true && "The public map says a mandate is declared and passes every check."}
            {agent.has_mandate === false && "The public map says no valid mandate is declared."}
          </p>
        )}
      </Sec>

      {m && (m.plan || m.owners || m.review || Object.keys(m.other).length > 0) && (
        <Sec title="More from agent.yaml">
          <dl className="lm-facts">
            {m.plan && <Row label="plan">{m.plan}</Row>}
            {m.owners && <Row label="owners"><Chips items={m.owners} /></Row>}
          </dl>
          {m.review && <><h4>review</h4><pre className="lm-json">{JSON.stringify(m.review, null, 2)}</pre></>}
          {Object.keys(m.other).length > 0 && <><h4>Other keys</h4><pre className="lm-json">{JSON.stringify(m.other, null, 2)}</pre></>}
        </Sec>
      )}
    </>
  );
}
