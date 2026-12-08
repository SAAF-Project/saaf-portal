import { getLivePrisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { canCreate, canOperate, commitment, isOwner, newToken, tokenHash, TOKEN_PATTERN } from "./security";
import { LiveError, countsFor, csvCell, displayAnswer, operatorNames, optionsFor, questionInput, record, score, text, validAnswer } from "./domain";

import { symposiumQuestions } from "./symposium";
import { symposiumBank } from "./symposium-bank";
import { profileInput } from "./profile";
import { livePanels } from "./panels";

type Tx = Prisma.TransactionClient;
type Event = Prisma.LiveEventGetPayload<object>;
type Question = Prisma.LiveQuestionGetPayload<object>;
const privateEnabled = (event: Event) => Boolean(event.privateNotice && process.env.LIVE_PRIVATE_INTAKE === "1");
// A released public poll takes answers for the whole event: nothing closes it but the end of the event
// (vote and the phone check the event status). Quiz and private questions keep an explicit open and close.
const isPoll = (question: Pick<Question,"type"|"participantOnly">) => question.type !== "quiz" && !question.participantOnly;
// Polls and private questions take answers from release until the event ends; only a quiz closes.
// A private question that the regie closes, or that the next private question replaces, stays answerable.
export const accepting = (question: Pick<Question,"status"|"type"|"participantOnly">) =>
  question.type !== "quiz" ? question.status !== "draft" : question.status === "open";
function codeInput(value: string) {
  const code = value.toLowerCase();
  if (!/^[a-z0-9-]{4,32}$/.test(code)) throw new LiveError("Onbekende bijeenkomst.", 404);
  return code;
}
async function eventByCode(code: string) {
  const event = await getLivePrisma().liveEvent.findUnique({ where: { code: codeInput(code) } });
  if (!event) throw new LiveError("Deze bijeenkomst bestaat niet.", 404);
  return event;
}
async function lockEvent(tx: Tx, id: string, exclusive = true) {
  // All state changes take this lock before touching a question. Votes take a
  // shared lock, permitting concurrency while close/end waits for accepted votes.
  if (exclusive) await tx.$queryRaw`SELECT id FROM "LiveEvent" WHERE id = ${id} FOR UPDATE`;
  else await tx.$queryRaw`SELECT id FROM "LiveEvent" WHERE id = ${id} FOR SHARE`;
  const event = await tx.liveEvent.findUnique({ where: { id } });
  if (!event) throw new LiveError("Bijeenkomst niet gevonden.", 404);
  return event;
}
async function rate(tx: Tx, key: string, limit: number) {
  const minute = Math.floor(Date.now() / 60000);
  const id = tokenHash(key + ":" + minute);
  const expires = new Date((minute + 2) * 60000);
  const result = await tx.$queryRaw<{count: number}[]>`
    INSERT INTO "LiveRateWindow" (key, count, "expiresAt") VALUES (${id}, 1, ${expires})
    ON CONFLICT (key) DO UPDATE SET count = "LiveRateWindow".count + 1
    RETURNING count`;
  if (result[0].count > limit) throw new LiveError("Te veel verzoeken. Wacht even en probeer opnieuw.", 429);
}
export async function join(code: string, token: string | undefined, ip: string) {
  const event = await eventByCode(code);
  if (event.status === "ended") throw new LiveError("Deze bijeenkomst is afgelopen.", 409, "This event has ended.");
  if (event.status !== "live") throw new LiveError("De bijeenkomst is nog niet geopend.", 409, "This event hasn’t opened yet.");
  if (token && TOKEN_PATTERN.test(token)) {
    const existing = await getLivePrisma().liveParticipant.findUnique({ where: { eventId_tokenHash: { eventId: event.id, tokenHash: tokenHash(token) } } });
    if (existing) return token;
  }
  const issued = newToken();
  await getLivePrisma().$transaction(async tx => {
    const locked = await lockEvent(tx, event.id, false);
    if (locked.status !== "live") throw new LiveError("De bijeenkomst is gesloten.", 409);
    // A whole venue may share an IP. This limits abuse without treating NAT as one guest.
    await rate(tx, "join:" + event.id + ":" + ip, 3000);
    await tx.liveParticipant.create({ data: { eventId: event.id, tokenHash: tokenHash(issued) } });
  });
  return issued;
}
export async function vote(code: string, token: string | undefined, questionId: string, value: unknown) {
  if (!token || !TOKEN_PATTERN.test(token)) throw new LiveError("Open de deelnamelink opnieuw om mee te doen.", 401);
  const event = await eventByCode(code);
  return getLivePrisma().$transaction(async tx => {
    const locked = await lockEvent(tx, event.id, false);
    if (locked.status !== "live") throw new LiveError("Deze bijeenkomst is gesloten.", 409);
    await tx.$queryRaw`SELECT id FROM "LiveQuestion" WHERE id = ${questionId} FOR SHARE`;
    const question = await tx.liveQuestion.findUnique({ where: { id: questionId } });
    if (!question || question.eventId !== event.id || !accepting(question) || (question.participantOnly && !privateEnabled(locked))) throw new LiveError("De stemming is gesloten.", 409, "Voting is closed for this question.");
    // Answers do not depend on what the screen shows: any released question, private ones included, may be answered later.
    const participant = await tx.liveParticipant.findUnique({ where: { eventId_tokenHash: { eventId: event.id, tokenHash: tokenHash(token) } } });
    if (!participant) throw new LiveError("Open de deelnamelink opnieuw om mee te doen.", 401);
    const answer = validAnswer(question, value);
    await rate(tx, "vote:" + participant.id, 60);
    // Database uniqueness prevents duplicate votes on retries, refresh and double taps.
    const response = await tx.liveResponse.upsert({ where: { questionId_participantId: { questionId, participantId: participant.id } }, create: { questionId, participantId: participant.id, value: answer }, update: { value: answer } });
    return { value: displayAnswer(question.type, response.value), question_id: questionId, confirmed_at: response.updatedAt.toISOString() };
  }, { maxWait: 10000, timeout: 10000 });
}
export async function mine(code: string, token?: string) {
  if (!token || !TOKEN_PATTERN.test(token)) return { joined: false, answers: [] };
  const event = await eventByCode(code);
  const participant = await getLivePrisma().liveParticipant.findUnique({
    where: { eventId_tokenHash: { eventId: event.id, tokenHash: tokenHash(token) } },
    include: { responses: { select: { questionId: true, value: true, updatedAt: true, question:{select:{type:true, participantOnly:true}} } } },
  });
  if (!participant) return { joined:false, answers:[] };
  const enabled = privateEnabled(event);
  // Every released private question stays on this participant's phone, newest first.
  const released = enabled ? await getLivePrisma().liveQuestion.findMany({
    where:{eventId:event.id,participantOnly:true,status:{not:"draft"}},orderBy:[{openedAt:"desc"},{position:"desc"}],
  }) : [];
  // A private question has no panel of its own. On the phone it belongs to the round of the public
  // question just before it in the running order, so it takes its place there like any other question.
  const running = released.length ? await getLivePrisma().liveQuestion.findMany({
    where:{eventId:event.id,participantOnly:false,panelKey:{not:null}},orderBy:{position:"asc"},select:{position:true,panelKey:true},
  }) : [];
  const roundFor = (position: number) => {
    let key = running[0]?.panelKey;
    for (const item of running) if (item.position < position) key = item.panelKey;
    const panel = livePanels.find(item => item.key === key);
    return panel ? {round_key:panel.key, round_title:panel.audienceTitle} : {};
  };
  return {
    joined:true,
    answers: participant.responses.filter(r => enabled || !r.question.participantOnly).map(r => ({
      question_id:r.questionId, value:displayAnswer(r.question.type,r.value), confirmed_at:r.updatedAt.toISOString(),
    })),
    private_questions: released.map(question => ({
      id:question.id, text:question.text, type:question.type, status:question.status,
      accepting:event.status === "live" && accepting(question), source_code:question.sourceCode,
      options:optionsFor(question, "en"), max_selections:question.maxSelections,
      opened_at:question.openedAt?.toISOString(), position:question.position, ...roundFor(question.position),
    })),
    private_notice:enabled ? event.privateNotice : null,
    profile_enabled:enabled && event.status === "live",
    profile_saved: enabled && !!participant.profile,
  };
}
export async function saveProfile(code: string, token: string | undefined, input: unknown) {
  if (!token || !TOKEN_PATTERN.test(token)) throw new LiveError("Open de deelnamelink opnieuw.", 401);
  const event = await eventByCode(code);
  const profile = profileInput(input);
  return getLivePrisma().$transaction(async tx => {
    const locked = await lockEvent(tx,event.id,false);
    if (locked.status !== "live" || !privateEnabled(locked)) throw new LiveError("Profielinvoer staat uit.", 403, "Profile submission is unavailable.");
    const participant = await tx.liveParticipant.findUnique({
      where:{eventId_tokenHash:{eventId:event.id,tokenHash:tokenHash(token)}},
    });
    if (!participant) throw new LiveError("Open de deelnamelink opnieuw.",401);
    await rate(tx,"profile:"+participant.id,10);
    await tx.liveParticipant.update({where:{id:participant.id},data:{profile}});
    return {profile_saved:true};
  });
}
export async function privateIntakeExport(id: string, username: string) {
  const event = await getLivePrisma().liveEvent.findUnique({where:{id}});
  if (!event || !isOwner(event,username) || !privateEnabled(event)) throw new LiveError("Geen toegang tot afgeschermde opvolging.",403);
  const participants = await getLivePrisma().liveParticipant.findMany({
    where:{eventId:id}, select:{profile:true,responses:{select:{value:true,question:{select:{id:true,sourceCode:true,type:true}}}}},
  });
  return {event_id:id, participants:participants.map(p => ({
    profile:p.profile,
    answers:p.responses.map(r => ({question_id:r.question.sourceCode ?? r.question.id, value:displayAnswer(r.question.type,r.value)})),
  }))};
}
async function aggregate(question: Question, options = optionsFor(question)) {
  const groups = await getLivePrisma().liveResponse.groupBy({ by: ["value"], where: { questionId: question.id }, _count: { _all: true } });
  const response_count = groups.reduce((sum,g) => sum + g._count._all,0);
  const totals = new Map<string,number>();
  for (const group of groups) {
    const values = question.type === "multi" ? displayAnswer("multi",group.value) as string[] : [group.value];
    for (const value of values) totals.set(value,(totals.get(value) ?? 0) + group._count._all);
  }
  return {response_count, counts:countsFor(options,Array.from(totals,([value,count])=>({value,count})))};
}
async function visibleQuestion(question: Question, language: "nl" | "en" = "nl") {
  const options = optionsFor(question, language);
  const {response_count,counts} = await aggregate(question, options);
  return {
    id:question.id, source_code:question.sourceCode, text:question.text, type:question.type, status:question.status,
    accepting:accepting(question), options, max_selections:question.maxSelections, response_count,
    counts:question.status === "revealed" ? counts : null,
    opened_at:question.openedAt?.toISOString(), closed_at:question.closedAt?.toISOString(),
    ai_commitment:question.aiCommitment, ai_committed_at:question.aiCommittedAt?.toISOString(),
    ...(question.status === "revealed" && question.type === "quiz" ? {
      correct_answer:question.correctAnswer, ai_answer:question.aiAnswer, answer_source:question.answerSource, ai_nonce:question.aiNonce,
    } : {}),
  };
}
export async function publicSnapshot(code: string) {
  const event = await eventByCode(code);
  const summary = {code:event.code,title:event.title,sponsor:event.sponsor,status:event.status};
  if (event.status === "draft") return {event:summary,question:null,panel:null,display_results:false,score:{ai:0,audience:0},rounds:[]};
  const active = event.activeQuestionId ? await getLivePrisma().liveQuestion.findUnique({where:{id:event.activeQuestionId}}) : null;
  const quizzes = await getLivePrisma().liveQuestion.findMany({
    where:{eventId:event.id,type:"quiz",status:"revealed",participantOnly:false},orderBy:{position:"asc"},
  });
  const rounds = await Promise.all(quizzes.map(async q => {
    const {counts} = await aggregate(q);
    return {question_id:q.id,question:q.text,correct_answer:q.correctAnswer,ai_answer:q.aiAnswer,
      ai_commitment:q.aiCommitment,ai_nonce:q.aiNonce,...score(counts,q.correctAnswer!,q.aiAnswer)};
  }));
  const question = active && !active.participantOnly && active.status !== "draft" ? await visibleQuestion(active, "en") : null;
  const definition = livePanels.find(panel=>panel.key===event.activePanelKey);
  const panelQuestions = definition ? await getLivePrisma().liveQuestion.findMany({
    where:{eventId:event.id,panelKey:definition.key,participantOnly:false,status:{not:"draft"}},orderBy:{position:"asc"},
  }) : [];
  const panel = definition ? {key:definition.key,title:definition.audienceTitle,questions:await Promise.all(panelQuestions.map(question => visibleQuestion(question, "en")))} : null;
  // Only the number of released private questions is public, so a phone knows when to fetch its own list.
  const privateReleased = privateEnabled(event) ? await getLivePrisma().liveQuestion.count({where:{eventId:event.id,participantOnly:true,status:{not:"draft"}}}) : 0;
  // The day is closing once the last question in the running order has been released; the phone then
  // moves the optional contact card to the top.
  const last = await getLivePrisma().liveQuestion.findFirst({where:{eventId:event.id},orderBy:{position:"desc"},select:{status:true}});
  const closing = event.status === "live" && !!last && last.status !== "draft";
  return {event:summary,question,panel,closing,rounds_released:await releasedRounds(event.id),display_results:event.showResults,participant_prompt:!!active?.participantOnly && active.status === "open" && privateEnabled(event),private_released:privateReleased,score:{ai:rounds.reduce((n,r)=>n+r.ai_point,0),audience:rounds.reduce((n,r)=>n+r.audience_point,0)},rounds};
}
// The phone is a fill-in app: every released public question, grouped per round, without results.
async function releasedRounds(eventId: string) {
  const started = (q: Question) => q.openedAt?.getTime() ?? 0;
  // Newest first: the question the room is answering now is at the top of the phone. A set released
  // together runs from the highest number down, so the phone always reads from the bottom up.
  const released = (await getLivePrisma().liveQuestion.findMany({
    where:{eventId,participantOnly:false,status:{not:"draft"}},orderBy:{position:"asc"},
  })).sort((a,b) => started(b)-started(a) || b.position-a.position);
  const phone = (q: Question) => ({id:q.id,source_code:q.sourceCode,text:q.text,type:q.type,status:q.status,
    accepting:accepting(q),opened_at:q.openedAt?.toISOString(),position:q.position,options:optionsFor(q,"en"),max_selections:q.maxSelections});
  const groups = new Map<string,{key:string;title:string;questions:ReturnType<typeof phone>[]}>();
  for (const q of released) {
    const panel = livePanels.find(item => item.key === q.panelKey);
    const key = panel?.key ?? (q.type === "quiz" ? "quiz" : "other");
    if (!groups.has(key)) groups.set(key,{key,title:panel?.audienceTitle ?? (key === "quiz" ? "AI vs the audience" : "Other questions"),questions:[]});
    groups.get(key)!.questions.push(phone(q));
  }
  return [...groups.values()];
}
export async function listEvents(username: string) {
  const events = await getLivePrisma().liveEvent.findMany({ where: username === "msacc" ? {} : { OR: [{ ownerUsername: username }, { operators: { has: username } }] }, orderBy: { createdAt: "desc" }, include: { _count: { select: { questions: true, participants: true } } } });
  return { events, can_create: canCreate(username) };
}
export async function createEvent(username: string, input: Record<string, unknown>) {
  if (!canCreate(username)) throw new LiveError("Je hebt geen recht om bijeenkomsten aan te maken.", 403);
  const title = text(input.title, "Titel", 160);
  const sponsor = text(input.sponsor ?? "", "Sponsor", 120, true);
  const code = codeInput(text(input.code, "Code", 32));
  const operators = operatorNames(input.operators ?? []);
  if (await getLivePrisma().liveEvent.findUnique({ where: { code } })) throw new LiveError("Deze eventcode is al in gebruik.", 409);
  return getLivePrisma().liveEvent.create({ data: { title, sponsor, code, ownerUsername: username, operators } });
}
export async function adminSnapshot(id: string, username: string) {
  const event = await getLivePrisma().liveEvent.findUnique({ where: { id }, include: { questions: { orderBy: { position: "asc" }, include: { _count: { select: { responses: true } } } }, _count: { select: { participants: true } } } });
  if (!event) throw new LiveError("Bijeenkomst niet gevonden.", 404);
  if (!canOperate(event, username)) throw new LiveError("Geen toegang tot deze bijeenkomst.", 403);
  return { event, is_owner: isOwner(event, username), presenter_url: safePresenterUrl(process.env.LIVE_PRESENTER_ORIGIN), export_token_available:!!process.env.LIVE_EXPORT_SECRET && process.env.LIVE_EXPORT_SECRET.length>=32, presenter_token_available:!!process.env.LIVE_PRESENTER_SECRET && process.env.LIVE_PRESENTER_SECRET.length>=32 };
}
function safePresenterUrl(value?: string) {
  try {
    const url = new URL(value ?? "");
    if (url.protocol === "https:" && url.hostname.endsWith(".ts.net") && !url.username && !url.password) return url.origin + "/regie";
  } catch { /* Optional deployment setting. */ }
  return null;
}
export async function administer(id: string, username: string, input: Record<string, unknown>) {
  return getLivePrisma().$transaction(async tx => {
    const event = await lockEvent(tx, id);
    if (!canOperate(event, username)) throw new LiveError("Geen toegang.", 403);
    const action = input.action;
    if (action === "update_event") {
      if (!isOwner(event, username)) throw new LiveError("Alleen de eigenaar wijzigt titel en operators.", 403);
      return tx.liveEvent.update({ where: { id }, data: { title: text(input.title, "Titel", 160), sponsor: text(input.sponsor ?? "", "Sponsor", 120, true), operators: operatorNames(input.operators ?? []) } });
    }
    if (action === "set_private_notice") {
      if (!isOwner(event,username) || process.env.LIVE_PRIVATE_INTAKE !== "1") throw new LiveError("Afgeschermde invoer is niet vrijgegeven.",403);
      if (await tx.liveQuestion.count({where:{eventId:id,participantOnly:true,status:"open"}})) throw new LiveError("Sluit eerst de afgeschermde vraag.",409);
      const notice = text(input.notice ?? "","Goedgekeurde deelnemerstoelichting",3000,true);
      return tx.liveEvent.update({where:{id},data:{privateNotice:notice || null}});
    }
    if (action === "publish") {
      if (event.status !== "draft") throw new LiveError("Deze bijeenkomst is al geopend.", 409);
      return tx.liveEvent.update({ where: { id }, data: { status: "live" } });
    }
    if (action === "end") {
      if (event.status !== "live") throw new LiveError("De bijeenkomst is niet live.", 409);
      const now = new Date();
      await tx.liveQuestion.updateMany({ where: { eventId: id, status: "open" }, data: { status: "closed", closedAt: now } });
      await tx.liveQuestion.updateMany({ where: { eventId: id, status: "revealed", closedAt: null }, data: { closedAt: now } });
      return tx.liveEvent.update({ where: { id }, data: { status: "ended", activePanelKey:null } });
    }
    if (action === "reopen") {
      // An event ended by mistake goes back to live with the same link, QR code and presenter token.
      // Answers stay; polls and private questions accept again, a closed quiz stays closed.
      if (!isOwner(event, username)) throw new LiveError("Alleen de eigenaar heropent een bijeenkomst.", 403);
      if (event.status !== "ended") throw new LiveError("Alleen een beëindigde bijeenkomst kan worden heropend.", 409);
      return tx.liveEvent.update({ where: { id }, data: { status: "live" } });
    }
    if (action === "delete_event") {
      if (!isOwner(event, username) || event.status !== "draft") throw new LiveError("Alleen de eigenaar kan een concept verwijderen.", 409);
      return tx.liveEvent.delete({ where: { id } });
    }
    if (action === "copy") {
      if (!canCreate(username)) throw new LiveError("Geen recht om bijeenkomsten aan te maken.", 403);
      const code = codeInput(text(input.code, "Nieuwe code", 32));
      if (await tx.liveEvent.findUnique({ where: { code } })) throw new LiveError("Deze code is al in gebruik.", 409);
      const questions = await tx.liveQuestion.findMany({ where: { eventId: id }, orderBy: { position: "asc" } });
      return tx.liveEvent.create({ data: { code, title: text(input.title, "Titel", 160), sponsor: event.sponsor, ownerUsername: username, operators: event.operators, questions: { create: questions.map(q => ({ position: q.position, text: q.text, type: q.type, options: q.options as Prisma.InputJsonValue, scaleMin: q.scaleMin, scaleMax: q.scaleMax, sourceCode:q.sourceCode, panelKey:q.panelKey, unknownOption:q.unknownOption, maxSelections:q.maxSelections, participantOnly:q.participantOnly, correctAnswer: q.correctAnswer, answerSource: q.answerSource })) } } });
    }
    if (action === "reset_rehearsal") {
      // Rehearsal only: back to a clean start with the same link, QR code and presenter token.
      if (!isOwner(event, username)) throw new LiveError("Alleen de eigenaar maakt een oefenronde leeg.", 403);
      if (!event.code.startsWith("test-")) throw new LiveError("Alleen een oefenbijeenkomst (code begint met test-) kan worden leeggemaakt.", 409);
      if (event.status === "draft") throw new LiveError("Deze oefenbijeenkomst is nog niet geopend.", 409);
      await tx.liveResponse.deleteMany({ where: { question: { eventId: id } } });
      await tx.liveParticipant.deleteMany({ where: { eventId: id } });
      await tx.liveQuestion.updateMany({ where: { eventId: id }, data: { status: "draft", openedAt: null, closedAt: null, revealedAt: null } });
      return tx.liveEvent.update({ where: { id }, data: { status: "live", activeQuestionId: null, activePanelKey: null, showResults: false } });
    }
    if (event.status === "ended" && action !== "reveal" && action !== "show" && action !== "present") throw new LiveError("Deze bijeenkomst is afgelopen.", 409);
    if (action === "open_panel" || action === "close_panel") return panelTransition(tx,event,text(input.panel,"Panel",40),action);
    if (action === "import_symposium" || action === "import_imran") {
      if (action === "import_symposium" && !event.code.startsWith("test-")) throw new LiveError("Gebruik de synthetische oefenset in een apart testevent.");
      if (await tx.liveQuestion.count({ where: { eventId: id } })) throw new LiveError("Importeer de set alleen in een lege bijeenkomst.", 409);
      const questions = action === "import_imran" ? symposiumBank(input.questions) : symposiumQuestions;
      await tx.liveQuestion.createMany({ data: questions.map((question, position) => ({ ...question, options: question.options, eventId: id, position })) });
      return tx.liveEvent.findUniqueOrThrow({ where: { id } });
    }
    if (action === "add_question") {
      const question = questionInput(input.question);
      const last = await tx.liveQuestion.aggregate({ where: { eventId: id }, _max: { position: true } });
      if ((last._max.position ?? -1) >= 99) throw new LiveError("Maximaal honderd vragen per bijeenkomst.");
      return tx.liveQuestion.create({ data: { ...question, options: question.options, eventId: id, position: (last._max.position ?? -1) + 1 } });
    }
    const questionId = text(input.question_id, "Vraag-ID", 100);
    const question = await tx.liveQuestion.findUnique({ where: { id: questionId } });
    if (!question || question.eventId !== id) throw new LiveError("Vraag niet gevonden.", 404);
    if (action === "update_question" || action === "delete_question") {
      if (question.status !== "draft") throw new LiveError("Alleen conceptvragen kunnen worden gewijzigd.", 409);
      if (action === "delete_question") return tx.liveQuestion.delete({ where: { id: questionId } });
      const updated = questionInput({...record(input.question),sourceCode:question.sourceCode});
      return tx.liveQuestion.update({ where: { id: questionId }, data: { ...updated, options: updated.options, aiAnswer: null, aiSource: null, aiNonce: null, aiCommitment: null, aiCommittedAt: null } });
    }
    if (action === "commit_ai") {
      if (question.type !== "quiz" || question.status !== "draft" || question.aiCommitment) throw new LiveError("Het AI-antwoord is al vastgelegd of deze vraag is niet geschikt.", 409);
      const answer = validAnswer(question, input.answer);
      const nonce = newToken();
      return tx.liveQuestion.update({ where: { id: questionId }, data: { aiAnswer: answer, aiSource: text(input.source, "AI-runverwijzing", 500), aiNonce: nonce, aiCommitment: commitment(questionId, answer, nonce), aiCommittedAt: new Date() } });
    }
    return transition(tx,event,question,action);
  }, { maxWait: 10000, timeout: 15000 });
}
async function transition(tx: Tx, event: Event, question: Question, action: unknown) {
  const {id} = event;
  const questionId = question.id;
  if (action === "open") {
    if (question.participantOnly && !privateEnabled(event)) throw new LiveError("Afgeschermde vraag is nog niet vrijgegeven.",409);
    if (event.status !== "live" || question.status !== "draft") throw new LiveError("Open eerst de bijeenkomst; iedere vraag kan één keer open.", 409);
    if (question.type === "quiz" && !question.aiCommitment) throw new LiveError("Leg eerst het AI-antwoord vast.", 409);
    // Other released questions stay open; opening only adds this one and puts it on screen.
    // Exception, enforced by the database: one open question without a set per event (private and reserve
    // questions). Opening the next one stops intake on the previous one.
    if (!question.panelKey) await tx.liveQuestion.updateMany({ where: { eventId: id, panelKey: null, status: "open", NOT: { id: questionId } }, data: { status: "closed", closedAt: new Date() } });
    await tx.liveEvent.update({ where: { id }, data: { activeQuestionId: questionId,activePanelKey:null,showResults:false } });
    return tx.liveQuestion.update({ where: { id: questionId }, data: { status: "open", openedAt: new Date() } });
  }
  if (action === "start") {
    // One cue per poll: release it to the phones if it is still a draft and put the live result on screen.
    // Repeating it only brings the question back on screen; answers keep coming in.
    if (!isPoll(question)) throw new LiveError("Start werkt alleen voor openbare peilingen; gebruik openen voor quiz- en afgeschermde vragen.", 409);
    if (event.status !== "live") throw new LiveError("De bijeenkomst is niet live.", 409);
    const now = new Date();
    await tx.liveEvent.update({ where: { id }, data: { activeQuestionId: questionId,activePanelKey:question.panelKey ?? event.activePanelKey,showResults:true } });
    return tx.liveQuestion.update({ where: { id: questionId }, data: { status: "revealed", openedAt:question.openedAt ?? now, revealedAt:question.revealedAt ?? now, closedAt:null } });
  }
  if (action === "close") {
    // Only quiz and private questions close. A public poll stays open until the event ends.
    if (isPoll(question)) throw new LiveError("Peilingen blijven open tot het einde van de bijeenkomst.", 409);
    if (question.status !== "open") throw new LiveError("Deze vraag is niet open.", 409);
    return tx.liveQuestion.update({ where: { id: questionId }, data: { status: "closed", closedAt: new Date() } });
  }
  if (action === "reveal") {
    if (question.participantOnly) throw new LiveError("Afgeschermde resultaten worden niet onthuld.",409);
    if (!["open","closed","revealed"].includes(question.status)) throw new LiveError("Open de vraag vóór het onthullen.", 409);
    // Revealing shows the live result; a poll keeps accepting answers.
    // A quiz stops at reveal: once the correct answer is public, later answers would change the score.
    await tx.liveEvent.update({ where: { id }, data: { activeQuestionId: questionId,activePanelKey:question.panelKey ?? event.activePanelKey,showResults:true } });
    return tx.liveQuestion.update({ where: { id: questionId }, data: { status: "revealed", revealedAt:question.revealedAt ?? new Date(),
      ...(question.type === "quiz" && !question.closedAt ? {closedAt:new Date()} : {}) } });
  }
  if (action === "present") {
    if (question.participantOnly || !["open","closed","revealed"].includes(question.status)) throw new LiveError("Toon een geopende of gesloten openbare vraag.",409);
    return tx.liveEvent.update({where:{id},data:{activeQuestionId:questionId,activePanelKey:question.panelKey ?? event.activePanelKey,showResults:false}});
  }
  if (action === "show") {
    if (question.status !== "revealed") throw new LiveError("Alleen onthulde resultaten kunnen terug op het scherm.", 409);
    return tx.liveEvent.update({ where: { id }, data: { activeQuestionId: questionId,activePanelKey:question.panelKey ?? event.activePanelKey,showResults:true } });
  }
  throw new LiveError("Onbekende handeling.");
}
export async function presenterStatus(code: string, sourceCode: string) {
  const event = await eventByCode(code);
  const question = await getLivePrisma().liveQuestion.findUnique({where:{eventId_sourceCode:{eventId:event.id,sourceCode}}});
  if (!question) throw new LiveError("Deze vraagcode staat niet in de gekoppelde bijeenkomst.",404);
  const enabled = !question.participantOnly || privateEnabled(event);
  return {
    event_status:event.status, status:question.status, accepting:event.status === "live" && accepting(question), participant_only:question.participantOnly, enabled,
    panel_key:question.panelKey, active_panel:event.activePanelKey, active:event.activeQuestionId===question.id, display_results:event.showResults,
    question:question.participantOnly ? null : await visibleQuestion(question),
  };
}
export async function presenterTransition(code: string, sourceCode: string, action: unknown) {
  if (action !== "start" && action !== "open" && action !== "close" && action !== "reveal" && action !== "present" && action !== "show") throw new LiveError("Onbekende regieactie.");
  const event = await eventByCode(code);
  await getLivePrisma().$transaction(async tx => {
    const locked = await lockEvent(tx,event.id);
    const question = await tx.liveQuestion.findUnique({where:{eventId_sourceCode:{eventId:event.id,sourceCode}}});
    if (!question) throw new LiveError("Deze vraagcode staat niet in de gekoppelde bijeenkomst.",404);
    // Repeated cues are safe: an already released question is not reopened, a revealed one is shown again.
    const done = action === "open" ? question.status !== "draft" && (isPoll(question) || question.status !== "closed")
      : action === "close" ? question.status !== "draft" && !accepting(question)
      : action === "reveal" && question.status === "revealed";
    if (done) {
      if (action==="reveal") await transition(tx,locked,question,"show");
      return;
    }
    if (locked.status !== "live") throw new LiveError("De bijeenkomst is niet live.",409);
    await transition(tx,locked,question,action);
  },{maxWait:10000,timeout:15000});
  return presenterStatus(code,sourceCode);
}

async function panelTransition(tx:Tx,event:Event,key:string,action:"open_panel"|"close_panel") {
  const definition=livePanels.find(panel=>panel.key===key);
  if (!definition) throw new LiveError("Onbekend panel.",404);
  if (event.status!=="live") throw new LiveError("De bijeenkomst is niet live.",409);
  const questions=await tx.liveQuestion.findMany({where:{eventId:event.id,panelKey:key},orderBy:{position:"asc"}});
  if (questions.length!==definition.codes.length || questions.some(q=>q.participantOnly || !definition.codes.includes(q.sourceCode ?? "") || !["choice","scale"].includes(q.type))) {
    throw new LiveError("Importeer en controleer eerst de volledige panelset met één antwoord per vraag.",409);
  }
  if (action==="open_panel") {
    // Releases the set's draft questions and puts its overview on screen. Other sets stay open;
    // repeating the cue only brings the overview back. Explicitly closed questions stay closed.
    await tx.liveQuestion.updateMany({where:{eventId:event.id,panelKey:key,status:"draft"},data:{status:"open",openedAt:new Date()}});
    return tx.liveEvent.update({where:{id:event.id},data:{activePanelKey:key,activeQuestionId:null,showResults:false}});
  }
  // close_panel only clears the screen; the set keeps accepting answers for the rest of the day.
  if (event.activePanelKey!==key) return event;
  return tx.liveEvent.update({where:{id:event.id},data:{activePanelKey:null,activeQuestionId:null,showResults:false}});
}
export async function presenterPanelStatus(code:string,key:string) {
  const event=await eventByCode(code);
  const definition=livePanels.find(panel=>panel.key===key);
  if (!definition) throw new LiveError("Onbekend panel.",404);
  const questions=await getLivePrisma().liveQuestion.findMany({where:{eventId:event.id,panelKey:key,participantOnly:false},orderBy:{position:"asc"}});
  return {event_status:event.status,panel_key:key,title:definition.title,active:event.activePanelKey===key,
    questions:await Promise.all(questions.map(question => visibleQuestion(question)))};
}
export async function presenterPanelTransition(code:string,key:string,action:unknown) {
  if (action!=="open_panel" && action!=="close_panel") throw new LiveError("Onbekende panelactie.");
  const event=await eventByCode(code);
  await getLivePrisma().$transaction(async tx=>panelTransition(tx,await lockEvent(tx,event.id),key,action),{maxWait:10000,timeout:15000});
  return presenterPanelStatus(code,key);
}
export async function resultExport(code: string) {
  const event = await eventByCode(code);
  const questions = await getLivePrisma().liveQuestion.findMany({ where: { eventId: event.id, status: "revealed", participantOnly:false }, orderBy: { position: "asc" } });
  const snapshots = await Promise.all(questions.map(async q => {
    const {counts,response_count} = await aggregate(q);
    // Intake continues after reveal. closed_at is the moment the counts are complete through: the latest of
    // an earlier close, the reveal and the last answer, so an unchanged question keeps the same revision.
    const latest = (await getLivePrisma().liveResponse.aggregate({where:{questionId:q.id},_max:{updatedAt:true}}))._max.updatedAt;
    const through = [q.closedAt, q.revealedAt, latest].filter((d): d is Date => !!d).sort((a,b) => b.getTime()-a.getTime())[0] ?? q.openedAt;
    return { schema_version: "1.0", event_id: event.id, event_code: code, question_id: q.id, question: q.text, type: q.type,
      closed_at: through?.toISOString(), accepting: event.status === "live" && accepting(q), response_count, counts, sponsor: event.sponsor, source_code:q.sourceCode,
      ...(q.type === "quiz" ? { correct_answer: q.correctAnswer, answer_source: q.answerSource, ai_answer: q.aiAnswer, ai_commitment: q.aiCommitment, ai_nonce: q.aiNonce, ...score(counts, q.correctAnswer!, q.aiAnswer) } : {}) };
  }));
  return { schema_version: "1.0", event_id: event.id, event_code: code, title: event.title, sponsor: event.sponsor, exported_at: new Date().toISOString(), questions: snapshots };
}
export function exportCsv(data: Awaited<ReturnType<typeof resultExport>>) {
  const header = ["event_id", "question_id", "question", "type", "closed_at", "response_count", "value", "label", "count", "sponsor"];
  return [header.map(csvCell).join(","), ...data.questions.flatMap(q => q.counts.map(c => [q.event_id, q.question_id, q.question, q.type, q.closed_at, q.response_count, c.value, c.label, c.count, q.sponsor].map(csvCell).join(",")))].join("\r\n") + "\r\n";
}
