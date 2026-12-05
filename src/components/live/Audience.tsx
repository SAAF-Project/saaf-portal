"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, Chart, Frame, JoinQr, LiveTransportError, type Counts } from "./Shared";
import { profileFields } from "@/lib/live/profile";
type Answer = string | string[];
type Question = {
  id:string; source_code?:string; text:string; type:string; status:string;
  options:{value:string; label:string; exclusive?:boolean}[]; max_selections?:number|null;
  response_count?:number; counts?:Counts|null;
  correct_answer?:string; ai_answer?:string; answer_source?:string; closed_at?:string; ai_commitment?:string;
};
type Snapshot = {
  event: {title:string; code:string; sponsor:string; status:string};
  question:Question|null; panel?:{key:string;title:string;questions:Question[]}|null; participant_prompt?:boolean;
  display_results?:boolean; score:{ai:number; audience:number}; rounds:unknown[];
};
type Mine = {
  joined:boolean; answers:{question_id:string; value:Answer}[];
  private_question?:Question|null; private_notice?:string|null; profile_enabled?:boolean; profile_saved?:boolean;
};
function sameAnswer(first:Answer|undefined, second:Answer|undefined) {
  if (Array.isArray(first) && Array.isArray(second)) return [...first].sort().join(",") === [...second].sort().join(",");
  return first === second;
}
export function Audience({code, projector = false}: {code: string; projector?: boolean}) {
  const [data, setData] = useState<Snapshot | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [confirmed, setConfirmed] = useState<Record<string, Answer>>({});
  const [joined, setJoined] = useState(false);
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState<Record<string, Answer>>({});
  const uncertainRef = useRef<Record<string, Answer>>({});
  const latestSnapshot = useRef<Snapshot | null>(null);
  const mineSequence = useRef(0);
  const connecting = useRef(false);
  const etag = useRef("");
  const [privateData,setPrivateData] = useState<Mine|null>(null);
  const [selectedQuestionId,setSelectedQuestionId] = useState<string|null>(null);
  const [selections,setSelections] = useState<{id:string; values:string[]}|null>(null);
  const [profileMessage,setProfileMessage] = useState("");
  const reconcile = useCallback(async (snapshot: Snapshot | null) => {
    const sequence = ++mineSequence.current;
    try {
      const mine = await api<Mine>("/api/live/" + code + "/mine");
      // A slow earlier read may not overwrite a newer vote confirmation/read.
      if (sequence !== mineSequence.current) return false;
      setJoined(mine.joined);
      setPrivateData(mine);
      if (!mine.joined) return false;
      const answers = Object.fromEntries(mine.answers.map(a => [a.question_id, a.value]));
      setConfirmed(answers);
      const pending = {...uncertainRef.current};
      const wasUncertain = Object.keys(pending).length > 0;
      for (const [questionId, intended] of Object.entries(pending)) {
        const active = mine.private_question?.id === questionId ? mine.private_question : snapshot?.panel?.questions.find(question=>question.id===questionId) ?? snapshot?.question;
        // While a vote might still be in flight, an old server value does not
        // prove rejection. Closure/advancing is authoritative: writes are locked.
        const closed = snapshot?.event.status === "ended" ||
          (!active && snapshot && !snapshot.participant_prompt) ||
          (active && (active.id !== questionId || active.status !== "open"));
        if (sameAnswer(answers[questionId],intended) || closed) delete pending[questionId];
      }
      uncertainRef.current = pending;
      setUncertain(pending);
      if (wasUncertain && !Object.keys(pending).length) setMessage("We rechecked your response with the server.");
      return true;
    } catch { return false; }
  }, [code]);
  const refresh = useCallback(async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetch("/api/live/" + code, { headers: etag.current ? { "If-None-Match": etag.current } : {}, signal: controller.signal });
      if (response.status === 304) {
        setError("");
        if (!projector && (Object.keys(uncertainRef.current).length || latestSnapshot.current?.participant_prompt)) await reconcile(latestSnapshot.current);
        return;
      }
      const snapshot = await response.json();
      if (!response.ok) {
        setError(typeof snapshot.error === "string" ? snapshot.error : "Couldn’t load the event. Try again.");
        return;
      }
      etag.current = response.headers.get("etag") || "";
      latestSnapshot.current = snapshot;
      setData(snapshot); setError("");
      if (!projector && (Object.keys(uncertainRef.current).length || snapshot.participant_prompt)) await reconcile(snapshot);
    } catch { setError("Connection lost. Trying again…"); }
    finally { clearTimeout(timer); }
  }, [code, projector, reconcile]);
  useEffect(() => {
    let stopped = false; let timer: ReturnType<typeof setTimeout>;
    async function tick() {
      if (!document.hidden) await refresh();
      if (!stopped) timer = setTimeout(tick, projector ? 1500 : 4500 + Math.random() * 1500);
    }
    void tick();
    const reconnect = () => {
      void refresh();
      if (!projector) void reconcile(latestSnapshot.current);
    };
    window.addEventListener("online", reconnect);
    document.addEventListener("visibilitychange", reconnect);
    return () => { stopped = true; clearTimeout(timer); window.removeEventListener("online", reconnect); document.removeEventListener("visibilitychange", reconnect); };
  }, [refresh, projector, reconcile]);
  const connect = useCallback(async () => {
    if (connecting.current) return;
    connecting.current = true;
    try {
      await api("/api/live/" + code + "/join", {});
      await reconcile(latestSnapshot.current);
      if (!Object.keys(uncertainRef.current).length) setMessage("");
    } catch (err) { setMessage(err instanceof Error && !(err instanceof LiveTransportError) ? err.message : "Couldn’t join. Try again."); }
    finally { connecting.current = false; }
  }, [code, reconcile]);
  useEffect(() => { if (!projector && data?.event.status === "live" && !joined) void connect(); }, [projector, data?.event.status, joined, connect]);
  useEffect(() => {
    if (!projector && joined) void reconcile(latestSnapshot.current);
  }, [data?.question?.id, data?.question?.status, data?.event.status, data?.participant_prompt, projector, joined, reconcile]);
  const panel = data?.panel;
  const q = projector ? data?.question : panel?.questions.length
    ? panel.questions.find(question=>question.id===selectedQuestionId) ?? panel.questions[0]
    : data?.question ?? (data?.participant_prompt ? privateData?.private_question : null);
  const showResults = !projector || data?.display_results !== false;
  const recorded = q ? confirmed[q.id] : undefined;
  const selected = q && selections?.id === q.id ? selections.values : Array.isArray(recorded) ? recorded : [];
  function toggle(value:string, exclusive:boolean) {
    if (!q) return;
    if (selected.includes(value)) {
      setSelections({id:q.id,values:selected.filter(item=>item!==value)});
    } else if (exclusive) {
      setSelections({id:q.id,values:[value]});
    } else {
      const current = selected.filter(item=>!q.options.find(option=>option.value===item)?.exclusive);
      if (current.length < (q.max_selections ?? q.options.length)) setSelections({id:q.id,values:[...current,value]});
    }
  }
  async function vote(value:Answer) {
    if (!q || busy || uncertainRef.current[q.id]) return;
    const id = q.id;
    ++mineSequence.current;
    setBusy(true);setMessage("");
    try {
      const result = await api<{value:Answer}>("/api/live/"+code+"/vote",{question_id:id,value});
      ++mineSequence.current;
      setConfirmed(previous=>({...previous,[id]:result.value}));
    } catch (err) {
      if (err instanceof LiveTransportError) {
        uncertainRef.current={...uncertainRef.current,[id]:value};
        setUncertain(uncertainRef.current);
        setMessage("We haven’t received confirmation yet. We’re checking whether your answer was saved.");
      } else setMessage(err instanceof Error ? err.message : "We couldn’t confirm your answer.");
      await reconcile(latestSnapshot.current);
    } finally {setBusy(false);void refresh();}
  }
  async function saveProfile(event:React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const profile = Object.fromEntries(new FormData(event.currentTarget));
    try {
      await api("/api/live/"+code+"/profile",{profile});
      setProfileMessage("Profile saved.");
      await reconcile(latestSnapshot.current);
    } catch (err) {setProfileMessage(err instanceof Error && !(err instanceof LiveTransportError) ? err.message : "We couldn’t confirm that your profile was saved.");}
  }
  return <Frame sponsor={data?.event.sponsor} projector={projector}>
    <div className="live-eyebrow">{data?.event.title || "Connecting to the event"}</div>
    {error && <p role="alert" className="live-note live-error">{error} <button className="live-button secondary" onClick={refresh}>Try again</button></p>}
    <div className={projector ? "live-grid" : ""}><section>
      {!projector && panel && <section className="live-card" aria-label="Questions for this session">
        <h2>{panel.title}</h2><p>Choose the best answer to each question. You can change your answer while voting is open.</p>
        <nav className="live-panel-nav" aria-label="Choose a question">{panel.questions.map(question=><button key={question.id}
          className={"live-button " + (q?.id===question.id ? "" : "secondary")}
          aria-current={q?.id===question.id ? "step" : undefined}
          onClick={()=>{setSelectedQuestionId(question.id);setMessage("");}}
        >{question.source_code?.replace("IM-","") ?? "Question"}{confirmed[question.id] ? " ✓" : ""}{question.status!=="open" ? " · closed" : ""}</button>)}</nav>
        <p className="live-muted">{panel.questions.filter(question=>confirmed[question.id]).length} of {panel.questions.length} responses confirmed. The presenter reveals the results one question at a time.</p>
      </section>}
      {!q ? <div className="live-empty">{projector && panel ? <><h1 className="live-title">{panel.title}</h1><p className="live-subtitle">Answer the questions on your phone.</p><div className="live-options">{panel.questions.map(question=><div key={question.id} className="live-option"><span className="live-option-tag">{question.source_code?.replace("IM-","")}</span>{question.text}</div>)}</div></> : <><h1 className="live-title">{data?.event.status === "ended" ? "Thank you for taking part." : "Waiting for the first question"}</h1><p className="live-subtitle">{data?.event.status === "ended" ? "The event has ended." : "Keep this page open. Questions appear here when the presenter opens voting."}</p>{!projector && data?.event.status === "live" && <p className="live-note live-success">{joined ? "You’re connected." : "Joining…"}</p>}</>}</div> : <>
        <div className="live-question-meta"><span className="live-status">{q.type === "quiz" ? "AI vs the audience" : q.type === "scale" ? "Poll · choose one number" : q.type === "choice" ? "Poll · choose one answer" : "Poll"}</span>{q.status === "revealed" && showResults && q.response_count !== undefined && <span className="live-count">{q.response_count} {q.response_count === 1 ? "response" : "responses"}</span>}<span className="live-muted">{q.status === "open" ? "Voting open" : q.status === "closed" ? "Voting closed" : showResults ? "Results" : "Question"}</span></div>
        <h1 className="live-title">{q.text}</h1>
        {q.counts && showResults ? <Chart counts={q.counts} total={q.response_count ?? 0} correct={q.correct_answer} multiple={q.type==="multi"}/> : projector ? <div className="live-options">{q.options.map(o => <div className="live-option" key={o.value}><span className="live-option-tag">{o.value}</span>{o.label}</div>)}</div> : q.type === "multi" ? <div className="live-options">
          <p>Choose up to {q.max_selections ?? q.options.length} options.</p>
          {q.options.map(o=><button key={o.value} className="live-option" aria-pressed={selected.includes(o.value)}
            disabled={q.status!=="open" || !joined || busy || !!uncertain[q.id]} onClick={()=>toggle(o.value,!!o.exclusive)}>{o.label}</button>)}
          <button className="live-button" disabled={!selected.length || busy || !joined || q.status!=="open" || !!uncertain[q.id]}
            onClick={()=>vote(selected)}>Confirm selection</button>
        </div> : <div className="live-options">{q.options.map(o => <button className="live-option" key={o.value} aria-pressed={!uncertain[q.id] && confirmed[q.id] === o.value} disabled={q.status !== "open" || !joined || busy || !!uncertain[q.id]} onClick={() => vote(o.value)}><span className="live-option-tag">{o.value}</span><span>{o.label}</span>{!uncertain[q.id] && confirmed[q.id] === o.value && <span style={{marginLeft:"auto"}} aria-label="Confirmed">✓</span>}</button>)}</div>}
        {!projector && uncertain[q.id] ? <p className="live-note" role="status">We’re checking whether we received your answer.</p> : !projector && confirmed[q.id] && <p className="live-note live-success" role="status">Answer confirmed: {q.options.filter(o => [confirmed[q.id]].flat().includes(o.value)).map(o=>o.label).join(", ")}. {q.status === "open" ? "You can change your answer while voting is open." : "Voting is closed."}</p>}
        {q.status === "closed" && <p className="live-note">Responses are saved. The presenter will reveal the results.</p>}
        {q.ai_commitment && q.status !== "revealed" && <p className="live-muted">The AI submitted its answer in advance. It will appear when the presenter reveals the results.</p>}
        {q.ai_answer && showResults && <p className="live-note">AI chose: <strong>{q.options.find(o => o.value === q.ai_answer)?.label}</strong></p>}
        {q.answer_source && showResults && <p className="live-source">Explanation: {q.answer_source}</p>}
      </>}
      {message && <p className="live-note live-error" role="alert">{message}</p>}
      {!projector && data?.event.status === "live" && !joined && <button className="live-button" onClick={connect}>Reconnect</button>}
      {!projector && privateData?.profile_enabled && <details className="live-card">
        <summary>{privateData.profile_saved ? "Profile saved" : "Complete your profile (optional)"}</summary>
        <p>{privateData.private_notice}</p>
        <form noValidate onSubmit={saveProfile}>
          {profileFields.map(field=><label key={field.key} className="live-field">{field.label}
            {"options" in field ? <select name={field.key}><option value="">Choose an option</option>{field.options.map(option=><option key={option.value} value={option.value}>{option.label}</option>)}</select>
              : <input name={field.key} maxLength={150} type={field.key==="email" ? "email" : "text"}/>}
          </label>)}
          <button className="live-button">Save profile</button>
        </form>
        {profileMessage && <p role="status">{profileMessage}</p>}
      </details>}
      {!projector && q && data?.participant_prompt && privateData?.private_notice && <p className="live-muted">{privateData.private_notice}</p>}
      {!projector && !privateData?.profile_enabled && <p className="live-muted" style={{marginTop:28}}>Use the same browser throughout the event. A guest cookie links your answers to this browser. You can take part without giving your name or email.</p>}
    </section>{projector && <aside><JoinQr code={code}/>{!!data?.rounds.length && <div className="live-score"><div><div className="live-eyebrow">Audience</div><div className="live-kpi">{data?.score.audience || 0}</div></div><div><div className="live-eyebrow">AI</div><div className="live-kpi">{data?.score.ai || 0}</div></div></div>}</aside>}</div>
  </Frame>;
}
