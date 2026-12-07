"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, Chart, Frame, JoinQr, LiveTransportError, type Counts } from "./Shared";
import { profileFields, profileInterests } from "@/lib/live/profile";
import { phoneRounds } from "@/lib/live/phone-order";
type Answer = string | string[];
type Question = {
  id:string; source_code?:string; text:string; type:string; status:string; accepting?:boolean; opened_at?:string;
  position?:number; round_key?:string|null; round_title?:string|null; own?:boolean;
  options:{value:string; label:string; exclusive?:boolean}[]; max_selections?:number|null;
  response_count?:number; counts?:Counts|null;
  correct_answer?:string; ai_answer?:string; answer_source?:string; closed_at?:string; ai_commitment?:string;
};
type Round = {key:string; title:string; questions:Question[]};
type Snapshot = {
  event: {title:string; code:string; sponsor:string; status:string};
  question:Question|null; panel?:{key:string;title:string;questions:Question[]}|null; participant_prompt?:boolean; private_released?:number; closing?:boolean;
  rounds_released?:Round[];
  display_results?:boolean; score:{ai:number; audience:number}; rounds:unknown[];
};
type Mine = {
  joined:boolean; answers:{question_id:string; value:Answer}[];
  private_questions?:Question[]; private_notice?:string|null; profile_enabled?:boolean; profile_saved?:boolean;
};
function sameAnswer(first:Answer|undefined, second:Answer|undefined) {
  if (Array.isArray(first) && Array.isArray(second)) return [...first].sort().join(",") === [...second].sort().join(",");
  return first === second;
}
// Older servers have no accepting flag: there only an open question takes answers.
const isAccepting = (question:Question) => question.accepting ?? question.status === "open";
const typeLabel = (type:string) => type === "quiz" ? "AI vs the audience" : type === "scale" ? "Choose one number" : type === "multi" ? "Choose one or more" : "Choose one answer";
export function Audience({code, projector = false}: {code: string; projector?: boolean}) {
  const [data, setData] = useState<Snapshot | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState<{id?:string; text:string}|null>(null);
  const [confirmed, setConfirmed] = useState<Record<string, Answer>>({});
  const [joined, setJoined] = useState(false);
  // Busy is kept per question: while one answer is on its way, every other question stays answerable.
  const [busy, setBusy] = useState<Record<string, true>>({});
  const busyRef = useRef<Record<string, true>>({});
  const [uncertain, setUncertain] = useState<Record<string, Answer>>({});
  const uncertainRef = useRef<Record<string, Answer>>({});
  const latestSnapshot = useRef<Snapshot | null>(null);
  const mineSequence = useRef(0);
  const connecting = useRef(false);
  const etag = useRef("");
  const [selections,setSelections] = useState<Record<string,string[]>>({});
  const [expanded,setExpanded] = useState<Record<string,boolean>>({});
  const [profileMessage,setProfileMessage] = useState<{ok:boolean; text:string}|null>(null);
  const [contactOpen,setContactOpen] = useState(false);
  const [profileBusy,setProfileBusy] = useState(false);
  // A new question shifts the cards down. A tap in that instant is not sent, so nobody answers a moved button;
  // the card says so, because a tap that disappears without a word reads as a saved answer.
  // The note stays on that card until its next tap goes through.
  const tapGuard = useRef(false);
  const [moved, setMoved] = useState<Record<string, true>>({});
  const markMoved = (id:string, on:boolean) => setMoved(previous => {
    if (!!previous[id] === on) return previous;
    const next = {...previous};
    if (on) next[id] = true; else delete next[id];
    return next;
  });
  const [privateData,setPrivateData] = useState<Mine|null>(null);
  const privateCount = useRef(0);
  const privateList = useRef<Question[]>([]);
  const releasedCount = (data?.rounds_released?.reduce((sum,round)=>sum+round.questions.length,0) ?? 0) + (privateData?.private_questions?.length ?? 0);
  useEffect(() => {
    tapGuard.current = true;
    const timer = setTimeout(() => { tapGuard.current = false; }, 700);
    return () => clearTimeout(timer);
  }, [releasedCount, data?.closing]);
  const reconcile = useCallback(async (snapshot: Snapshot | null) => {
    const sequence = ++mineSequence.current;
    try {
      const mine = await api<Mine>("/api/live/" + code + "/mine");
      // A slow earlier read may not overwrite a newer vote confirmation/read.
      if (sequence !== mineSequence.current) return false;
      setJoined(mine.joined);
      setPrivateData(mine);
      privateCount.current = mine.private_questions?.length ?? 0;
      privateList.current = mine.private_questions ?? [];
      if (!mine.joined) return false;
      const answers = Object.fromEntries(mine.answers.map(a => [a.question_id, a.value]));
      setConfirmed(answers);
      const pending = {...uncertainRef.current};
      const wasUncertain = Object.keys(pending).length > 0;
      const released = snapshot?.rounds_released?.flatMap(round => round.questions) ?? [];
      for (const [questionId, intended] of Object.entries(pending)) {
        const question = mine.private_questions?.find(item => item.id === questionId) ?? released.find(item => item.id === questionId);
        // While a vote might still be in flight, an old server value does not
        // prove rejection. A stopped intake is authoritative: writes are locked.
        const stopped = snapshot?.event.status === "ended" || !question || !isAccepting(question);
        if (sameAnswer(answers[questionId],intended) || stopped) delete pending[questionId];
      }
      uncertainRef.current = pending;
      setUncertain(pending);
      if (wasUncertain && !Object.keys(pending).length) setMessage({text:"We rechecked your responses with the server."});
      return true;
    } catch { return false; }
  }, [code]);
  // The phone asks for its own answers and private questions only when something may have changed for it:
  // an answer awaits confirmation, a private question is being asked, or the number of released private questions differs.
  const needsMine = (snapshot: Snapshot | null) => !!(Object.keys(uncertainRef.current).length || snapshot?.participant_prompt
    || (snapshot?.private_released ?? 0) !== privateCount.current);
  const refresh = useCallback(async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetch("/api/live/" + code, { headers: etag.current ? { "If-None-Match": etag.current } : {}, signal: controller.signal });
      if (response.status === 304) {
        setError("");
        if (!projector && needsMine(latestSnapshot.current)) await reconcile(latestSnapshot.current);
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
      if (!projector && needsMine(snapshot)) await reconcile(snapshot);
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
      if (!Object.keys(uncertainRef.current).length) setMessage(null);
    } catch (err) { setMessage({text:err instanceof Error && !(err instanceof LiveTransportError) ? err.message : "Couldn’t join. Try again."}); }
    finally { connecting.current = false; }
  }, [code, reconcile]);
  useEffect(() => { if (!projector && data?.event.status === "live" && !joined) void connect(); }, [projector, data?.event.status, joined, connect]);
  useEffect(() => {
    if (!projector && joined) void reconcile(latestSnapshot.current);
  }, [data?.event.status, data?.participant_prompt, data?.private_released, projector, joined, reconcile]);

  function selectedFor(question:Question) {
    const recorded = confirmed[question.id];
    return selections[question.id] ?? (Array.isArray(recorded) ? recorded : []);
  }
  function toggle(question:Question, value:string, exclusive:boolean) {
    if (tapGuard.current) { markMoved(question.id, true); return; }
    markMoved(question.id, false);
    const selected = selectedFor(question);
    if (selected.includes(value)) {
      setSelections(previous=>({...previous,[question.id]:selected.filter(item=>item!==value)}));
    } else if (exclusive) {
      setSelections(previous=>({...previous,[question.id]:[value]}));
    } else {
      const current = selected.filter(item=>!question.options.find(option=>option.value===item)?.exclusive);
      if (current.length < (question.max_selections ?? question.options.length)) setSelections(previous=>({...previous,[question.id]:[...current,value]}));
    }
  }
  async function vote(question:Question, value:Answer) {
    const id = question.id;
    if (busyRef.current[id] || uncertainRef.current[id]) return;
    if (tapGuard.current) { markMoved(id, true); return; }
    markMoved(id, false);
    ++mineSequence.current;
    busyRef.current = {...busyRef.current, [id]: true};
    setBusy(busyRef.current);setMessage(null);
    // A round someone answers in stays unfolded, also once its last question is answered or a newer round arrives.
    const roundKey = phoneRounds(latestSnapshot.current?.rounds_released ?? [], privateList.current).find(round => round.questions.some(item => item.id === id))?.key;
    if (roundKey) setExpanded(previous => previous[roundKey] === undefined ? {...previous, [roundKey]: true} : previous);
    try {
      const result = await api<{value:Answer}>("/api/live/"+code+"/vote",{question_id:id,value});
      ++mineSequence.current;
      setConfirmed(previous=>({...previous,[id]:result.value}));
      setSelections(previous=>{const next={...previous}; delete next[id]; return next;});
    } catch (err) {
      if (err instanceof LiveTransportError) {
        uncertainRef.current={...uncertainRef.current,[id]:value};
        setUncertain(uncertainRef.current);
        setMessage({id,text:"We haven’t received confirmation yet. We’re checking whether your answer was saved."});
      } else setMessage({id,text:err instanceof Error ? err.message : "We couldn’t confirm your answer."});
      await reconcile(latestSnapshot.current);
    } finally {
      const rest = {...busyRef.current}; delete rest[id];
      busyRef.current = rest; setBusy(rest);
      void refresh();
    }
  }
  async function saveProfile(event:React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (profileBusy) return;
    const profile = Object.fromEntries(new FormData(event.currentTarget));
    setProfileBusy(true);setProfileMessage(null);
    try {
      await api("/api/live/"+code+"/profile",{profile});
      setProfileMessage({ok:true,text:"Thank you. We will be in touch."});
      setContactOpen(false);
      await reconcile(latestSnapshot.current);
    } catch (err) {setProfileMessage({ok:false,text:err instanceof Error && !(err instanceof LiveTransportError) ? err.message : "We couldn’t confirm that your details were saved. Try again."});}
    finally {setProfileBusy(false);}
  }
  // Optional contact card. It sits below the questions all day and moves to the top when the day is closing.
  // It starts as one button, so it never pushes the newest question off the screen.
  function contactCard() {
    const saved = !!privateData?.profile_saved;
    return <section className="live-card" aria-labelledby="stay-involved">
      <div className="live-question-meta"><span className="live-status">Optional</span></div>
      <h2 id="stay-involved">Stay involved.</h2>
      {saved && !contactOpen ? <>
        <p className="live-note live-success" role="status">Thank you. We will be in touch.</p>
        <button type="button" className="live-button secondary" onClick={()=>{setProfileMessage(null);setContactOpen(true);}}>Change my details</button>
      </> : <>
        <p>Would you like to help with follow-up research, or take part in a pilot? Leave your details and we will contact you. You can skip this.</p>
        {!contactOpen ? <button type="button" className="live-button" onClick={()=>setContactOpen(true)}>Leave my details</button>
          : <form noValidate onSubmit={saveProfile}>
            {profileInterests.map(interest=><label key={interest.key} className="live-check"><input type="checkbox" name={interest.key}/><span>{interest.label}</span></label>)}
            {profileFields.map(field=><label key={field.key} className="live-field">{field.label}
              <input name={field.key} maxLength={150} type={field.type} autoComplete={field.autoComplete}/></label>)}
            <p className="live-muted">SAAF uses these details only to contact you about what you ticked. We link your details to the answers you gave today. We do not share them with others. You can have them removed at any time via info@saafproject.com.</p>
            <button className="live-button" disabled={profileBusy}>Send my details</button>
          </form>}
        {profileMessage && !profileMessage.ok && <p className="live-note live-error" role="alert">{profileMessage.text}</p>}
      </>}
    </section>;
  }

  // Phone: a fill-in app. One card per released question, grouped per round; results stay on the big screen.
  function questionCard(question:Question, heading:"h2"|"h3" = "h3") {
    const ended = data?.event.status === "ended";
    const open = isAccepting(question) && data?.event.status === "live";
    const recorded = confirmed[question.id];
    const checking = !!uncertain[question.id];
    const disabled = !open || !joined || !!busy[question.id] || checking;
    const selected = selectedFor(question);
    const Heading = heading;
    return <article key={question.id} className="live-card" aria-labelledby={"q-" + question.id}>
      <div className="live-question-meta">
        {question.source_code && <span className="live-option-tag">{question.source_code.replace("IM-","")}</span>}
        <span className="live-status">{typeLabel(question.type)}</span>
        {question.own && <span className="live-status">For you · not shown on the big screen</span>}
        {data?.question?.id === question.id && data.event.status === "live" ? <span className="live-status"><span className="live-dot"/>On the big screen now</span>
          : !open && <span className="live-muted">Closed</span>}
      </div>
      <Heading id={"q-" + question.id}>{question.text}</Heading>
      {question.type === "multi" ? <div className="live-options">
        <p className="live-muted">Choose up to {question.max_selections ?? question.options.length} options.</p>
        {question.options.map(o=><button key={o.value} className="live-option" aria-pressed={selected.includes(o.value)}
          disabled={disabled} onClick={()=>toggle(question,o.value,!!o.exclusive)}>{o.label}</button>)}
        {open && <button className="live-button" disabled={!selected.length || disabled || sameAnswer(selected, recorded)}
          onClick={()=>vote(question,selected)}>{recorded ? "Update selection" : "Confirm selection"}</button>}
      </div> : <div className="live-options">{question.options.map(o => {
        const chosen = !checking && recorded === o.value;
        return <button className="live-option" key={o.value} aria-pressed={chosen} disabled={disabled} onClick={() => vote(question,o.value)}>
          <span className="live-option-tag">{o.value}</span><span>{o.label}</span>{chosen && <span style={{marginLeft:"auto"}} aria-label="Your answer">✓</span>}
        </button>;
      })}</div>}
      {checking ? <p className="live-note" role="status">We’re checking whether we received your answer.</p>
        : recorded ? <p className="live-note live-success" role="status">Your answer: {question.options.filter(o => [recorded].flat().includes(o.value)).map(o=>o.label).join(", ")}. {open ? "You can change it at any time." : ended ? "" : "This question is closed."}</p>
        : <p className="live-muted" role="status">{open ? "Not answered yet. You can answer at any time." : ended ? "Not answered." : "Not answered. This question is closed."}</p>}
      {question.own && privateData?.private_notice && <p className="live-muted">{privateData.private_notice}</p>}
      {moved[question.id] && <p className="live-note" role="alert">A new question just appeared and moved this one. Tap your answer again.</p>}
      {message?.id === question.id && <p className="live-note live-error" role="alert">{message.text}</p>}
    </article>;
  }
  function phone() {
    // Private questions stay on the phone once asked, in the round they were asked in. Their answers never
    // reach the big screen. The newest question is always the first card, whoever it is for.
    const rounds = phoneRounds(data?.rounds_released ?? [], (privateData?.private_questions ?? []).map(question => ({...question, own:true})));
    const contactEnabled = !!privateData?.profile_enabled;
    const ended = data?.event.status === "ended";
    const latest = rounds[0]?.key;
    return <>
      {!rounds.length ? <div className="live-empty">
        <h1 className="live-title">{ended ? "Thank you for taking part." : "Waiting for the first questions"}</h1>
        <p className="live-subtitle">{ended ? "The event has ended." : "Keep this page open. Each question appears here when it comes up on the big screen, and it stays here so you can answer it later."}</p>
        {data?.event.status === "live" && <p className="live-note live-success">{joined ? "You’re connected." : "Joining…"}</p>}
      </div> : <>
        <h1 className="live-title">{ended ? "Thank you for taking part." : "Your questions"}</h1>
        <p className="live-subtitle">{ended ? "The event has ended. These are the answers you gave." : "The newest question is at the top. Answer whenever you like; you can change your answers all day. The results appear on the big screen."}</p>
        {contactEnabled && data?.closing && contactCard()}
        {rounds.map(round => {
          const answered = round.questions.filter(question => confirmed[question.id]).length;
          const todo = ended ? 0 : round.questions.filter(question => isAccepting(question) && !confirmed[question.id]).length;
          // The newest round and every round with a question still to answer start unfolded, so a started
          // question never folds away before it is answered. Fully answered earlier rounds start folded.
          const isOpen = expanded[round.key] ?? (round.key === latest || (joined && todo > 0));
          return <section key={round.key} aria-labelledby={"round-" + round.key}>
            <h2 className="live-panel-label" id={"round-" + round.key} style={{margin:"28px 0 0"}}>
              <button type="button" aria-expanded={isOpen} onClick={()=>setExpanded(previous=>({...previous,[round.key]:!isOpen}))}
                style={{all:"unset",cursor:"pointer",display:"flex",justifyContent:"space-between",alignItems:"baseline",gap:12,width:"100%",padding:"6px 0"}}>
                <span>{round.title}</span>
                <span className="live-muted">{todo ? <strong style={{color:"var(--indigo)"}}>{todo} to answer · </strong> : null}{answered} of {round.questions.length} answered{answered === round.questions.length ? " ✓" : ""} {isOpen ? "▾" : "▸"}</span>
              </button>
            </h2>
            {isOpen && round.questions.map(question => questionCard(question))}
          </section>;
        })}
      </>}
      {message && !message.id && <p className="live-note live-error" role="alert">{message.text}</p>}
      {data?.event.status === "live" && !joined && <button className="live-button" onClick={connect}>Reconnect</button>}
      {contactEnabled && !data?.closing && contactCard()}
      {!privateData?.profile_enabled && <p className="live-muted" style={{marginTop:28}}>Use the same browser throughout the event. A guest cookie links your answers to this browser. You can take part without giving your name or email.</p>}
    </>;
  }

  // Projector: unchanged. It follows the presenter's active question or panel and shows results.
  const panel = data?.panel;
  const q = data?.question;
  const showResults = data?.display_results !== false;
  return <Frame sponsor={data?.event.sponsor} projector={projector}>
    <div className="live-eyebrow">{data?.event.title || "Connecting to the event"}</div>
    {error && <p role="alert" className="live-note live-error">{error} <button className="live-button secondary" onClick={refresh}>Try again</button></p>}
    {!projector ? <section>{phone()}</section> : <div className="live-grid"><section>
      {!q ? <div className="live-empty">{panel ? <><h1 className="live-title">{panel.title}</h1><p className="live-subtitle">Answer the questions on your phone.</p><div className="live-options">{panel.questions.map(question=><div key={question.id} className="live-option"><span className="live-option-tag">{question.source_code?.replace("IM-","")}</span>{question.text}</div>)}</div></> : <><h1 className="live-title">{data?.event.status === "ended" ? "Thank you for taking part." : "Waiting for the first question"}</h1><p className="live-subtitle">{data?.event.status === "ended" ? "The event has ended." : "Keep this page open. Questions appear here when the presenter opens voting."}</p></>}</div> : <>
        <div className="live-question-meta"><span className="live-status">{q.type === "quiz" ? "AI vs the audience" : q.type === "scale" ? "Poll · choose one number" : q.type === "choice" ? "Poll · choose one answer" : "Poll"}</span>{q.status === "revealed" && showResults && q.response_count !== undefined && <span className="live-count">{q.response_count} {q.response_count === 1 ? "response" : "responses"}</span>}<span className="live-muted">{q.status === "open" ? "Voting open" : q.status === "closed" ? "Voting closed" : showResults ? "Results" : "Question"}</span></div>
        <h1 className="live-title">{q.text}</h1>
        {q.counts && showResults ? <Chart counts={q.counts} total={q.response_count ?? 0} correct={q.correct_answer} multiple={q.type==="multi"}/> : <div className="live-options">{q.options.map(o => <div className="live-option" key={o.value}><span className="live-option-tag">{o.value}</span>{o.label}</div>)}</div>}
        {q.status === "closed" && <p className="live-note">Responses are saved. The presenter will reveal the results.</p>}
        {q.ai_commitment && q.status !== "revealed" && <p className="live-muted">The AI submitted its answer in advance. It will appear when the presenter reveals the results.</p>}
        {q.ai_answer && showResults && <p className="live-note">AI chose: <strong>{q.options.find(o => o.value === q.ai_answer)?.label}</strong></p>}
        {q.answer_source && showResults && <p className="live-source">Explanation: {q.answer_source}</p>}
      </>}
      {message && <p className="live-note live-error" role="alert">{message.text}</p>}
    </section><aside><JoinQr code={code}/>{!!data?.rounds.length && <div className="live-score"><div><div className="live-eyebrow">Audience</div><div className="live-kpi">{data?.score.audience || 0}</div></div><div><div className="live-eyebrow">AI</div><div className="live-kpi">{data?.score.ai || 0}</div></div></div>}</aside></div>}
  </Frame>;
}
