import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { commitment } from "./security";
let prisma: PrismaClient;
vi.mock("@/lib/prisma",()=>({getLivePrisma:()=>prisma}));
import { administer, adminSnapshot, createEvent, exportCsv, join, mine, publicSnapshot, resultExport, vote, presenterStatus, presenterTransition, presenterPanelStatus, presenterPanelTransition, saveProfile, privateIntakeExport } from "./service";
let db: PGlite; let server:PGLiteSocketServer; let sequence=0;
const base={text:"Welk antwoord?",type:"quiz",options:[{value:"A",label:"Een"},{value:"B",label:"Twee"}],correctAnswer:"A",answerSource:"Synthetic test evidence"};
async function fixture(type="quiz") {
  const event=await createEvent("msacc",{code:"test-"+(++sequence),title:"Synthetic rehearsal",sponsor:"NOREA",operators:["operator"]});
  const question=await administer(event.id,"msacc",{action:"add_question",question:{...base,type}}) as {id:string};
  await administer(event.id,"msacc",{action:"publish"});
  return {event,question};
}
const testBank = [
  ...Array.from({length:3},(_,i)=>`R0${i+1}`),
  ...Array.from({length:47},(_,i)=>`Q${String(i+1).padStart(2,"0")}`),
].map(code=>{
  const multi=["R03","Q11","Q17","Q28","Q29","Q31","Q42","Q43","Q45"].includes(code);
  const scale=["Q02","Q25","Q26","Q41"].includes(code);
  return {sourceCode:"IM-"+code,type:multi ? "multi" : scale ? "scale" : "choice",
    text:code==="Q06" ? "Synthetische afgeschermde budgetvraag?" : "Synthetische vraag voor de repetitie?",
    scaleMin:1,scaleMax:5,unknownOption:["Q02","Q41"].includes(code),maxSelections:["Q29","Q45"].includes(code) ? 3 : undefined,
    options:Array.from({length:code==="Q37" ? 10 : 9},(_,i)=>({value:String.fromCharCode(65+i),label:`Keuze ${i+1}`}))};
});
beforeAll(async()=>{
  db=await PGlite.create();
  await db.exec([readFileSync("prisma/migrations/202611150001_saaf_live/migration.sql","utf8"), readFileSync("prisma/migrations/202612010001_saaf_presenter/migration.sql","utf8"), readFileSync("prisma/migrations/202612040001_live_panels/migration.sql","utf8")].join("\n"));
  server=new PGLiteSocketServer({db,host:"127.0.0.1",port:0});await server.start();
  // One backend connection: PGlite is for SQL/service integration, not load evidence.
  const connectionString="postgresql://postgres:postgres@"+server.getServerConn()+"/saaf_live_test";
  prisma=new PrismaClient({adapter:new PrismaPg({connectionString,max:1})});
});
afterAll(async()=>{await prisma?.$disconnect();await server?.stop();await db?.close();});
describe("SAAF Live service + PostgreSQL semantics (isolated PGlite)",()=>{
  it("imports the private symposium bank atomically and only once", async () => {
    const event = await createEvent("msacc", {code:"test-import",title:"Rehearsal"});
    await administer(event.id,"msacc",{action:"import_symposium"});
    await expect(administer(event.id,"msacc",{action:"import_symposium"})).rejects.toThrow("lege bijeenkomst");
    const result = await adminSnapshot(event.id,"msacc");
    expect(result.event.questions).toHaveLength(13);
    expect(result.event.questions.every(q => q.aiCommitment === null)).toBe(true);
    expect((await publicSnapshot(event.code)).question).toBeNull();
  });
  it("imports all source codes as single answers and rejects multiple choices", async () => {
    const event=await createEvent("msacc",{code:"test-imran",title:"Imran rehearsal"});
    await administer(event.id,"msacc",{action:"import_imran",questions:testBank});
    const questions=(await adminSnapshot(event.id,"msacc")).event.questions;
    expect(questions).toHaveLength(50);
    expect(questions.filter(q=>q.type==="multi")).toHaveLength(0);
    expect(questions.find(q=>q.sourceCode==="IM-Q37")?.options).toHaveLength(10);
    expect(questions.find(q=>q.sourceCode==="IM-Q25")?.text).toBe(questions.find(q=>q.sourceCode==="IM-Q26")?.text);
    await administer(event.id,"msacc",{action:"publish"});
    const id=questions.find(q=>q.sourceCode==="IM-Q45")!.id;
    const token=await join(event.code,undefined,"test");
    const other=await join(event.code,undefined,"test");
    await presenterTransition(event.code,"IM-Q45","open");
    await presenterTransition(event.code,"IM-Q45","open");
    await expect(vote(event.code,token,id,["A","B","C","D"])).rejects.toThrow();
    await expect(vote(event.code,token,id,["B","A"])).rejects.toThrow();
    await vote(event.code,token,id,"B");
    await vote(event.code,token,id,"A");
    await vote(event.code,other,id,"C");
    expect((await publicSnapshot(event.code)).question).toMatchObject({response_count:2,counts:null});
    expect((await mine(event.code,token)).answers[0].value).toBe("A");
    await expect(presenterTransition(event.code,"IM-Q45","close")).rejects.toThrow("Peilingen blijven open");
    expect((await resultExport(event.code)).questions).toHaveLength(0);
    await presenterTransition(event.code,"IM-Q45","reveal");
    expect((await resultExport(event.code)).questions[0]).toMatchObject({source_code:"IM-Q45",response_count:2});
    const result=(await publicSnapshot(event.code)).question!;
    expect(result.counts?.slice(0,3).map(o=>o.count)).toEqual([1,0,1]);
  });
  it("localizes the public panel and the unknown option while preserving Presenter and export values", async () => {
    const event=await createEvent("msacc",{code:"test-english-ui",title:"English UI rehearsal"});
    await administer(event.id,"msacc",{action:"import_imran",questions:testBank});
    await administer(event.id,"msacc",{action:"publish"});
    await presenterPanelTransition(event.code,"opening","open_panel");
    const panel=(await publicSnapshot(event.code)).panel!;
    expect(panel.title).toBe("Opening questions");
    const question=panel.questions.find(q=>q.source_code==="IM-Q02")!;
    expect(question.options.at(-1)).toEqual({value:"unknown",label:"Unknown"});
    expect((await presenterStatus(event.code,"IM-Q02")).question?.options.at(-1)).toEqual({value:"unknown",label:"Onbekend"});
    const guest=await join(event.code,undefined,"english-ui-test");
    await vote(event.code,guest,question.id,"unknown");
    expect((await mine(event.code,guest)).answers[0].value).toBe("unknown");
    await presenterTransition(event.code,"IM-Q02","reveal");
    expect((await publicSnapshot(event.code)).question?.counts?.at(-1)).toEqual({value:"unknown",label:"Unknown",count:1});
    expect((await resultExport(event.code)).questions[0].counts.at(-1)).toEqual({value:"unknown",label:"Onbekend",count:1});
  });
  it("keeps profiles and private questions away from public and Presenter results", async () => {
    const event=await createEvent("msacc",{code:"test-private",title:"Private rehearsal",operators:["operator"]});
    await administer(event.id,"msacc",{action:"import_imran",questions:testBank});
    await administer(event.id,"msacc",{action:"publish"});
    const token=await join(event.code,undefined,"test");
    const profile={name:"Fixture Guest",email:"fixture@example.invalid",jobTitle:"Auditor",organization:"Example Audit",research:true};
    await expect(saveProfile(event.code,token,profile)).rejects.toThrow("staat uit");
    await expect(presenterTransition(event.code,"IM-Q06","open")).rejects.toThrow("vrijgegeven");
    vi.stubEnv("LIVE_PRIVATE_INTAKE","1");
    try {
      await administer(event.id,"msacc",{action:"set_private_notice",notice:"Synthetische gegevens voor een afgeschermde proef."});
      // The contact card needs all four fields, a valid address and at least one reason.
      await expect(saveProfile(event.code,token,{...profile,organization:""})).rejects.toThrow("Organisation ontbreekt");
      await expect(saveProfile(event.code,token,{...profile,email:"fixture"})).rejects.toThrow("e-mailadres");
      await expect(saveProfile(event.code,token,{...profile,research:false})).rejects.toThrow("onderzoek, pilot");
      expect((await mine(event.code,token)).profile_saved).toBe(false);
      await saveProfile(event.code,token,profile);
      expect((await mine(event.code,token)).profile_saved).toBe(true);
      await presenterTransition(event.code,"IM-Q06","open");
      const guest=await mine(event.code,token);
      const asked=guest.private_questions![0];
      expect(asked).toMatchObject({source_code:"IM-Q06",accepting:true});
      // On the phone it belongs to the round of the public question before it, not to a fixed spot at the top.
      expect(asked).toMatchObject({round_key:"saaf",round_title:"Questions about SAAF"});
      expect(typeof asked.position).toBe("number");
      expect(asked.opened_at).toBeTruthy();
      expect(asked.text).toContain("budget");
      expect(await publicSnapshot(event.code)).toMatchObject({question:null,participant_prompt:true,private_released:1});
      expect(JSON.stringify(await publicSnapshot(event.code))).not.toContain("budget");
      expect(await presenterStatus(event.code,"IM-Q06")).toMatchObject({question:null,participant_only:true});
      await vote(event.code,token,asked.id,"A");
      await presenterTransition(event.code,"IM-Q06","close");
      // Closing in the regie, or the next question on screen, no longer takes the private question off the phone.
      expect((await mine(event.code,token)).private_questions).toMatchObject([{source_code:"IM-Q06",status:"closed",accepting:true}]);
      await vote(event.code,token,asked.id,"B");
      await vote(event.code,token,asked.id,"A");
      // A public question on screen and the next private question leave the earlier one answerable.
      await presenterTransition(event.code,"IM-Q07","start");
      await presenterTransition(event.code,"IM-Q36","open");
      const later=(await mine(event.code,token)).private_questions!;
      expect(later.map(question=>[question.source_code,question.status,question.accepting])).toEqual([["IM-Q36","open",true],["IM-Q06","closed",true]]);
      expect(later.map(question=>question.round_key)).toEqual(["innovators","saaf"]);
      expect(await publicSnapshot(event.code)).toMatchObject({private_released:2});
      const late=await join(event.code,undefined,"late-guest");
      await vote(event.code,late,asked.id,"C");
      await vote(event.code,late,later[0].id,later[0].options[0].value);
      await presenterTransition(event.code,"IM-Q36","close");
      await expect(presenterTransition(event.code,"IM-Q06","reveal")).rejects.toThrow("Afgeschermde");
      await expect(privateIntakeExport(event.id,"operator")).rejects.toThrow("Geen toegang");
      const shielded=(await privateIntakeExport(event.id,"msacc")).participants;
      expect(shielded.find(participant=>participant.profile)).toMatchObject({profile:{...profile,pilot:false},answers:[{question_id:"IM-Q06",value:"A"}]});
      expect(JSON.stringify(await publicSnapshot(event.code))).not.toContain("fixture@example.invalid");
      expect(shielded.find(participant=>!participant.profile)?.answers.map(answer=>answer.question_id).sort()).toEqual(["IM-Q06","IM-Q36"]);
      // The public export holds the started public question only; the end of the event stops private intake too.
      expect((await resultExport(event.code)).questions.map(question=>question.source_code)).toEqual(["IM-Q07"]);
      // The day is closing once the last question in the running order is released.
      expect(await publicSnapshot(event.code)).toMatchObject({closing:false});
      await presenterTransition(event.code,"IM-Q47","open");
      expect(await publicSnapshot(event.code)).toMatchObject({closing:true,private_released:3});
      await administer(event.id,"msacc",{action:"end"});
      expect(await publicSnapshot(event.code)).toMatchObject({closing:false});
      await expect(vote(event.code,token,asked.id,"B")).rejects.toThrow("gesloten");
      await expect(saveProfile(event.code,token,profile)).rejects.toThrow("staat uit");
      expect((await mine(event.code,token)).private_questions?.map(question=>question.accepting)).toEqual([false,false,false]);
    } finally {vi.unstubAllEnvs();}
  });
  it("requires a real AI commit and hides answers until reveal",async()=>{
    const {event,question}=await fixture();
    await expect(administer(event.id,"msacc",{action:"open",question_id:question.id})).rejects.toThrow("AI-antwoord");
    await administer(event.id,"operator",{action:"commit_ai",question_id:question.id,answer:"B",source:"Synthetic model run / test / 2026-11-15"});
    await expect(administer(event.id,"msacc",{action:"commit_ai",question_id:question.id,answer:"A",source:"retry"})).rejects.toThrow();
    await administer(event.id,"operator",{action:"open",question_id:question.id});
    const before=await publicSnapshot(event.code);
    expect(before.question).not.toHaveProperty("correct_answer");expect(before.question).not.toHaveProperty("ai_answer");expect(before.question).not.toHaveProperty("ai_nonce");expect(before.rounds).toEqual([]);
    await administer(event.id,"operator",{action:"close",question_id:question.id});
    await administer(event.id,"operator",{action:"reveal",question_id:question.id});
    const after=await publicSnapshot(event.code);
    expect(after.question).toMatchObject({correct_answer:"A",ai_answer:"B"});
    expect(after.question?.ai_commitment).toBe(commitment(question.id,"B",after.question!.ai_nonce!));
  });
  it("retries update one vote and a poll cannot be closed",async()=>{
    const {event,question}=await fixture("choice");await administer(event.id,"msacc",{action:"open",question_id:question.id});
    const token=await join(event.code,undefined,"local-test");expect(await join(event.code,token,"local-test")).toBe(token);
    await vote(event.code,token,question.id,"A");await vote(event.code,token,question.id,"A");await vote(event.code,token,question.id,"B");
    expect(await prisma.liveResponse.count({where:{questionId:question.id}})).toBe(1);
    expect((await mine(event.code,token)).answers[0].value).toBe("B");
    await expect(administer(event.id,"msacc",{action:"close",question_id:question.id})).rejects.toThrow("Peilingen blijven open");
    await vote(event.code,token,question.id,"B");
    await administer(event.id,"msacc",{action:"reveal",question_id:question.id});
    const result=await resultExport(event.code);expect(result.questions[0].response_count).toBe(1);expect(result.questions[0].counts[1].count).toBe(1);
    expect(JSON.stringify(result)).not.toContain(token);expect(JSON.stringify(result)).not.toContain("participant");expect(exportCsv(result)).toContain('"response_count"');
  });
  it("enforces event isolation and operator permissions",async()=>{
    const {event,question}=await fixture("choice");const other=await fixture("choice");
    await expect(adminSnapshot(event.id,"stranger")).rejects.toThrow("Geen toegang");
    await expect(administer(event.id,"operator",{action:"update_event",title:"changed",sponsor:"",operators:[]})).rejects.toThrow("eigenaar");
    await expect(administer(event.id,"msacc",{action:"open",question_id:other.question.id})).rejects.toThrow("niet gevonden");
    await administer(event.id,"msacc",{action:"open",question_id:question.id});
    const otherToken=await join(other.event.code,undefined,"test");await expect(vote(event.code,otherToken,question.id,"A")).rejects.toThrow("opnieuw");
  });
  it("keeps every released poll answerable, also after the next loose question and after reveal",async()=>{
    const {event,question}=await fixture("choice");const second=await administer(event.id,"msacc",{action:"add_question",question:{...base,type:"choice"}}) as {id:string};
    const token=await join(event.code,undefined,"test");
    await administer(event.id,"msacc",{action:"open",question_id:question.id});
    await administer(event.id,"msacc",{action:"open",question_id:second.id});
    // The database allows one question without a set in status open; the earlier poll still takes answers.
    expect((await prisma.liveQuestion.findUniqueOrThrow({where:{id:question.id}})).status).toBe("closed");
    await vote(event.code,token,question.id,"A");
    await vote(event.code,token,second.id,"A");
    await administer(event.id,"msacc",{action:"reveal",question_id:second.id});
    expect((await publicSnapshot(event.code)).question).toMatchObject({status:"revealed",accepting:true});
    await vote(event.code,token,second.id,"B");
    expect((await mine(event.code,token)).answers.find(a=>a.question_id===second.id)?.value).toBe("B");
    await administer(event.id,"msacc",{action:"reveal",question_id:question.id});
    await vote(event.code,token,question.id,"B");
    await expect(administer(event.id,"msacc",{action:"open",question_id:question.id})).rejects.toThrow("één keer");
    await expect(administer(event.id,"msacc",{action:"close",question_id:second.id})).rejects.toThrow("Peilingen blijven open");
  });
  it("reopens polls that an older version had closed",async()=>{
    const {event,question}=await fixture("choice");const second=await administer(event.id,"msacc",{action:"add_question",question:{...base,type:"choice"}}) as {id:string};
    const token=await join(event.code,undefined,"test");
    const past=new Date(Date.now()-3600_000);
    await prisma.liveQuestion.update({where:{id:question.id},data:{status:"closed",openedAt:past,closedAt:past}});
    await prisma.liveQuestion.update({where:{id:second.id},data:{status:"revealed",openedAt:past,closedAt:past,revealedAt:past}});
    await vote(event.code,token,question.id,"A");
    await vote(event.code,token,second.id,"B");
    const rounds=(await publicSnapshot(event.code)).rounds_released ?? [];
    expect(rounds.flatMap(r=>r.questions).every(q=>q.accepting)).toBe(true);
    const exported=(await resultExport(event.code)).questions[0];
    expect(Date.parse(exported.closed_at!)).toBeGreaterThan(past.getTime());
  });
  it("empties a rehearsal for a clean run and refuses that for a real event",async()=>{
    const {event,question}=await fixture("choice");
    await administer(event.id,"msacc",{action:"start",question_id:question.id});
    const token=await join(event.code,undefined,"test");await vote(event.code,token,question.id,"A");
    await expect(administer(event.id,"operator",{action:"reset_rehearsal"})).rejects.toThrow("eigenaar");
    await administer(event.id,"msacc",{action:"reset_rehearsal"});
    expect(await prisma.liveResponse.count({where:{questionId:question.id}})).toBe(0);
    expect(await prisma.liveParticipant.count({where:{eventId:event.id}})).toBe(0);
    expect(await prisma.liveQuestion.findUniqueOrThrow({where:{id:question.id}})).toMatchObject({status:"draft",openedAt:null,revealedAt:null,closedAt:null});
    expect(await publicSnapshot(event.code)).toMatchObject({event:{status:"live"},question:null,rounds_released:[]});
    expect((await mine(event.code,token)).joined).toBe(false);
    await administer(event.id,"msacc",{action:"end"});
    await administer(event.id,"msacc",{action:"reset_rehearsal"});
    expect((await publicSnapshot(event.code)).event.status).toBe("live");
    const real=await createEvent("msacc",{code:"symposium-"+(++sequence),title:"Echt event"});
    await administer(real.id,"msacc",{action:"publish"});
    await expect(administer(real.id,"msacc",{action:"reset_rehearsal"})).rejects.toThrow("oefenbijeenkomst");
  });
  it("reopens an ended event with its answers, and only for the owner",async()=>{
    const {event,question}=await fixture("choice");
    await administer(event.id,"msacc",{action:"start",question_id:question.id});
    const token=await join(event.code,undefined,"test");await vote(event.code,token,question.id,"A");
    await expect(administer(event.id,"msacc",{action:"reopen"})).rejects.toThrow("beëindigde");
    await administer(event.id,"msacc",{action:"end"});
    await expect(vote(event.code,token,question.id,"B")).rejects.toThrow();
    await expect(administer(event.id,"operator",{action:"reopen"})).rejects.toThrow("eigenaar");
    await administer(event.id,"msacc",{action:"reopen"});
    expect((await publicSnapshot(event.code)).event.status).toBe("live");
    await vote(event.code,token,question.id,"B");
    expect((await mine(event.code,token)).answers.find(a=>a.question_id===question.id)?.value).toBe("B");
    expect(await prisma.liveResponse.count({where:{questionId:question.id}})).toBe(1);
  });
  it("stops quiz intake at reveal so the score cannot change",async()=>{
    const {event,question}=await fixture();
    await administer(event.id,"operator",{action:"commit_ai",question_id:question.id,answer:"B",source:"Synthetic model run"});
    await administer(event.id,"operator",{action:"open",question_id:question.id});
    const token=await join(event.code,undefined,"test");await vote(event.code,token,question.id,"B");
    await administer(event.id,"operator",{action:"reveal",question_id:question.id});
    expect((await publicSnapshot(event.code)).question).toMatchObject({status:"revealed",accepting:false,correct_answer:"A"});
    await expect(vote(event.code,token,question.id,"A")).rejects.toThrow("gesloten");
  });
  it("copy keeps questions but drops participants, results and AI commits",async()=>{
    const {event,question}=await fixture();await administer(event.id,"msacc",{action:"commit_ai",question_id:question.id,answer:"A",source:"synthetic-run"});
    const copied=await administer(event.id,"msacc",{action:"copy",code:"test-copy",title:"Next meeting"}) as {id:string};
    const {event:copy}=await adminSnapshot(copied.id,"msacc");expect(copy.status).toBe("draft");expect(copy.questions).toHaveLength(1);expect(copy.questions[0].aiCommitment).toBeNull();expect(copy._count.participants).toBe(0);expect(copy.questions[0]._count.responses).toBe(0);
  });
  it("ending closes votes but still permits revealing the final result",async()=>{
    const {event,question}=await fixture("choice");await administer(event.id,"msacc",{action:"open",question_id:question.id});const token=await join(event.code,undefined,"test");await vote(event.code,token,question.id,"A");
    await administer(event.id,"msacc",{action:"end"});await expect(vote(event.code,token,question.id,"B")).rejects.toThrow("gesloten");await expect(join(event.code,undefined,"test")).rejects.toThrow("afgelopen");await administer(event.id,"msacc",{action:"reveal",question_id:question.id});expect((await resultExport(event.code)).questions[0].response_count).toBe(1);
  });
});

async function panelFixture() {
  const event=await createEvent("msacc",{code:"test-panel-"+(++sequence),title:"Synthetische panelrepetitie",operators:["operator"]});
  await administer(event.id,"msacc",{action:"import_imran",questions:testBank});
  await administer(event.id,"msacc",{action:"publish"});
  const questions=(await adminSnapshot(event.id,"msacc")).event.questions;
  return {event,questions,q:(code:string)=>questions.find(q=>q.sourceCode==="IM-"+code)!};
}
describe("Panel intake independent of display cues",()=>{
  it("opens a complete set once, hides other panels and accepts out-of-order answers",async()=>{
    const {event,q}=await panelFixture();
    const token=await join(event.code,undefined,"panel-test");
    await expect(vote(event.code,token,q("Q31").id,"A")).rejects.toThrow();
    expect((await publicSnapshot(event.code)).panel).toBeNull();
    await presenterPanelTransition(event.code,"technology-panel","open_panel");
    await presenterPanelTransition(event.code,"technology-panel","open_panel");
    const snapshot=await publicSnapshot(event.code);
    expect(snapshot.question).toBeNull();
    expect(snapshot.panel?.questions.map(q=>q.source_code)).toEqual(["IM-Q31","IM-Q32","IM-Q33","IM-Q34"]);
    expect(snapshot.panel?.questions.every(q=>q.status==="open" && q.type==="choice" && q.counts===null)).toBe(true);
    await vote(event.code,token,q("Q34").id,"C");
    await vote(event.code,token,q("Q31").id,"A");
    await vote(event.code,token,q("Q34").id,"B");
    await vote(event.code,token,q("Q34").id,"B");
    expect((await mine(event.code,token)).answers).toHaveLength(2);
    expect((await mine(event.code,token)).answers.find(a=>a.question_id===q("Q34").id)?.value).toBe("B");
    for (const bad of [["A"],["A","B"],null,"not-an-option",42]) await expect(vote(event.code,token,q("Q32").id,bad)).rejects.toThrow();
    await expect(vote(event.code,token,q("Q30").id,"A")).rejects.toThrow();
    // Another set opens next to this one; earlier sets keep accepting answers.
    await presenterPanelTransition(event.code,"academia","open_panel");
    await presenterTransition(event.code,"IM-Q01","open");
    await vote(event.code,token,q("Q32").id,"A");
    await vote(event.code,token,q("Q14").id,"A");
    const phone=(await publicSnapshot(event.code)).rounds_released ?? [];
    expect(phone.map(r=>r.key)).toEqual(["opening","academia","technology-panel"]);
    // A set released together runs from the highest number down: the phone always reads from the bottom up.
    expect(phone.find(r=>r.key==="academia")?.questions.map(q=>q.source_code)).toEqual(["IM-Q20","IM-Q19","IM-Q18","IM-Q17","IM-Q16","IM-Q15","IM-Q14"]);
    expect(phone.find(r=>r.key==="technology-panel")?.questions.every(q=>q.accepting)).toBe(true);
    expect(phone.find(r=>r.key==="opening")?.questions.map(q=>q.source_code)).toEqual(["IM-Q01"]);
    expect(JSON.stringify(phone)).not.toContain("counts");
    expect(JSON.stringify(phone)).not.toContain("budget");
  });
  it("reveals the live result while intake continues and requires an explicit display cue on revisits",async()=>{
    const {event,q}=await panelFixture();
    const token=await join(event.code,undefined,"panel-test");
    await presenterPanelTransition(event.code,"technology-panel","open_panel");
    await vote(event.code,token,q("Q31").id,"B");
    await presenterTransition(event.code,"IM-Q31","present");
    expect(await publicSnapshot(event.code)).toMatchObject({display_results:false,question:{source_code:"IM-Q31",counts:null}});
    expect((await resultExport(event.code)).questions).toEqual([]);
    await presenterTransition(event.code,"IM-Q31","reveal");
    const revealed=await presenterStatus(event.code,"IM-Q31");
    expect(revealed).toMatchObject({status:"revealed",accepting:true,display_results:true,question:{response_count:1,accepting:true}});
    expect(revealed.question?.closed_at).toBeUndefined();
    const firstExport=(await resultExport(event.code)).questions[0];
    expect((await resultExport(event.code)).questions[0].closed_at).toBe(firstExport.closed_at);
    const late=await join(event.code,undefined,"panel-test-late");
    await vote(event.code,late,q("Q31").id,"A");
    await vote(event.code,token,q("Q31").id,"A");
    expect((await presenterStatus(event.code,"IM-Q31")).question).toMatchObject({response_count:2});
    const later=(await resultExport(event.code)).questions[0];
    expect(later.response_count).toBe(2);
    expect(Date.parse(later.closed_at)).toBeGreaterThanOrEqual(Date.parse(firstExport.closed_at));
    await vote(event.code,token,q("Q32").id,"C");
    await presenterTransition(event.code,"IM-Q32","present");
    expect((await publicSnapshot(event.code)).question).toMatchObject({source_code:"IM-Q32",counts:null});
    await presenterTransition(event.code,"IM-Q31","present");
    expect(await publicSnapshot(event.code)).toMatchObject({display_results:false,question:{status:"revealed"}});
    await presenterTransition(event.code,"IM-Q31","reveal");
    expect(await presenterStatus(event.code,"IM-Q31")).toMatchObject({display_results:true,accepting:true});
    const exported=await resultExport(event.code);
    expect(exported.questions.map(q=>q.source_code)).toEqual(["IM-Q31"]);
    expect(exported.questions[0].counts.reduce((sum,c)=>sum+c.count,0)).toBe(exported.questions[0].response_count);
    expect(JSON.stringify(exported)).not.toContain(token);
  });
  it("close_panel only clears the screen; only an explicit close or the end stops intake",async()=>{
    const {event,q}=await panelFixture();
    await administer(event.id,"operator",{action:"open_panel",panel:"technology-panel"});
    const token=await join(event.code,undefined,"panel-test");
    await vote(event.code,token,q("Q34").id,"A");
    await presenterTransition(event.code,"IM-Q31","present");
    await presenterTransition(event.code,"IM-Q31","reveal");
    await administer(event.id,"operator",{action:"close_panel",panel:"technology-panel"});
    await presenterPanelTransition(event.code,"technology-panel","close_panel");
    expect(await presenterPanelStatus(event.code,"technology-panel")).toMatchObject({active:false});
    expect(await presenterStatus(event.code,"IM-Q34")).toMatchObject({status:"open",accepting:true,question:{counts:null}});
    await vote(event.code,token,q("Q34").id,"B");
    await presenterPanelTransition(event.code,"technology-panel","open_panel");
    expect(await presenterPanelStatus(event.code,"technology-panel")).toMatchObject({active:true});
    await expect(administer(event.id,"operator",{action:"close",question_id:q("Q34").id})).rejects.toThrow("Peilingen blijven open");
    await expect(presenterTransition(event.code,"IM-Q34","close")).rejects.toThrow("Peilingen blijven open");
    expect(await presenterStatus(event.code,"IM-Q34")).toMatchObject({status:"open",accepting:true});
    await vote(event.code,token,q("Q34").id,"A");
    expect((await resultExport(event.code)).questions.map(q=>q.source_code)).toEqual(["IM-Q31"]);
    await presenterPanelTransition(event.code,"accountancy","open_panel");
    await presenterTransition(event.code,"IM-Q34","present");
    expect(await publicSnapshot(event.code)).toMatchObject({question:{source_code:"IM-Q34"},panel:{key:"technology-panel"},display_results:false});
    await presenterTransition(event.code,"IM-Q31","show");
    expect(await publicSnapshot(event.code)).toMatchObject({question:{source_code:"IM-Q31"},display_results:true});
  });
  it("starts one question at a time: the phone gets it and the screen shows the live result",async()=>{
    const {event,q}=await panelFixture();
    const token=await join(event.code,undefined,"panel-test");
    await expect(vote(event.code,token,q("Q07").id,"A")).rejects.toThrow();
    const first=await presenterTransition(event.code,"IM-Q07","start");
    expect(first).toMatchObject({status:"revealed",accepting:true,active:true,display_results:true,panel_key:"regulators",
      question:{source_code:"IM-Q07",response_count:0,accepting:true}});
    expect(first.question?.counts?.every(c=>c.count===0)).toBe(true);
    // Only the started question is released; the rest of the set stays a draft.
    expect((await presenterStatus(event.code,"IM-Q08")).status).toBe("draft");
    await expect(vote(event.code,token,q("Q08").id,"A")).rejects.toThrow("gesloten");
    expect((await publicSnapshot(event.code)).rounds_released?.map(r=>[r.key,r.questions.map(x=>x.source_code)])).toEqual([["regulators",["IM-Q07"]]]);
    await vote(event.code,token,q("Q07").id,"A");
    await new Promise(resolve=>setTimeout(resolve,5));
    await presenterTransition(event.code,"IM-Q08","start");
    await new Promise(resolve=>setTimeout(resolve,5));
    await presenterTransition(event.code,"IM-Q14","start");
    const snapshot=await publicSnapshot(event.code);
    expect(snapshot).toMatchObject({question:{source_code:"IM-Q14"},display_results:true});
    // Newest first: newest round on top, newest question on top within a round.
    expect(snapshot.rounds_released?.map(r=>[r.key,r.questions.map(x=>x.source_code)])).toEqual([["academia",["IM-Q14"]],["regulators",["IM-Q08","IM-Q07"]]]);
    expect(JSON.stringify(snapshot.rounds_released)).not.toContain("counts");
    // Going back in the running order shows the earlier question again and keeps its answers.
    const again=await presenterTransition(event.code,"IM-Q07","start");
    expect(again).toMatchObject({status:"revealed",accepting:true,active:true,question:{response_count:1}});
    expect(again.question?.opened_at).toBe(first.question?.opened_at);
    await vote(event.code,token,q("Q07").id,"B");
    expect((await presenterStatus(event.code,"IM-Q07")).question).toMatchObject({response_count:1});
    expect((await resultExport(event.code)).questions.map(x=>x.source_code)).toEqual(["IM-Q07","IM-Q08","IM-Q14"]);
    await expect(presenterTransition(event.code,"IM-Q06","start")).rejects.toThrow("openbare peilingen");
    await expect(presenterTransition(event.code,"IM-Q99","start")).rejects.toThrow("niet in de gekoppelde");
    // The welcome set can still go to the phones in one cue, without showing a question.
    await presenterPanelTransition(event.code,"arrival","open_panel");
    expect(await publicSnapshot(event.code)).toMatchObject({question:null,panel:{key:"arrival"}});
    expect((await publicSnapshot(event.code)).rounds_released?.[0]).toMatchObject({key:"arrival",questions:[{source_code:"IM-R03"},{source_code:"IM-R02"},{source_code:"IM-R01"}]});
    await administer(event.id,"msacc",{action:"end"});
    await expect(presenterTransition(event.code,"IM-Q09","start")).rejects.toThrow("niet live");
    await expect(vote(event.code,token,q("Q07").id,"A")).rejects.toThrow("gesloten");
  });
  it("stores every answer when one phone answers several questions at the same moment",async()=>{
    // The phone no longer waits for one answer before it sends the next.
    const {event}=await panelFixture();
    const token=await join(event.code,undefined,"panel-test");
    const started=[];
    for (const code of ["IM-Q07","IM-Q08","IM-Q09","IM-Q10"]) started.push((await presenterTransition(event.code,code,"start")).question!);
    const sent=await Promise.all(started.map(question=>vote(event.code,token,question.id,question.options[0].value)));
    expect(sent.map(answer=>answer.question_id).sort()).toEqual(started.map(question=>question.id).sort());
    expect((await mine(event.code,token)).answers).toHaveLength(4);
    for (const code of ["IM-Q07","IM-Q08","IM-Q09","IM-Q10"]) expect((await presenterStatus(event.code,code)).question).toMatchObject({response_count:1});
  });
  it("keeps private fields out, preserves grouping on copies and refuses incomplete sets",async()=>{
    const {event,q}=await panelFixture();
    const copied=await administer(event.id,"msacc",{action:"copy",code:"test-panel-copy-"+(++sequence),title:"Kopie"}) as {id:string};
    const copy=(await adminSnapshot(copied.id,"msacc")).event;
    expect(copy.activePanelKey).toBeNull();
    expect(copy.questions.find(q=>q.sourceCode==="IM-Q31")?.panelKey).toBe("technology-panel");
    expect(copy.questions.filter(q=>q.participantOnly).every(q=>q.panelKey===null)).toBe(true);
    await presenterPanelTransition(event.code,"saaf","open_panel");
    const panel=(await publicSnapshot(event.code)).panel!;
    expect(panel.questions.map(q=>q.source_code)).toEqual(["IM-Q04","IM-Q05"]);
    expect(JSON.stringify(panel)).not.toContain("budget");
    await expect(administer(event.id,"stranger",{action:"close_panel",panel:"saaf"})).rejects.toThrow("Geen toegang");
    await presenterPanelTransition(event.code,"saaf","close_panel");
    await administer(event.id,"msacc",{action:"delete_question",question_id:q("Q34").id});
    await expect(presenterPanelTransition(event.code,"technology-panel","open_panel")).rejects.toThrow("volledige panelset");
    expect((await presenterStatus(event.code,"IM-Q31")).status).toBe("draft");
    await expect(presenterPanelTransition(event.code,"unknown","open_panel")).rejects.toThrow("Onbekend");
    await expect(administer(copy.id,"msacc",{action:"open_panel",panel:"technology-panel"})).rejects.toThrow("niet live");
  });
  it("isolates guest tokens and freezes all remaining questions when the day ends",async()=>{
    const first=await panelFixture(),second=await panelFixture();
    await presenterPanelTransition(first.event.code,"technology-panel","open_panel");
    await presenterPanelTransition(second.event.code,"technology-panel","open_panel");
    const token=await join(first.event.code,undefined,"panel-test");
    await expect(vote(second.event.code,token,second.q("Q31").id,"A")).rejects.toThrow("opnieuw");
    await expect(vote(first.event.code,token,second.q("Q31").id,"A")).rejects.toThrow();
    await vote(first.event.code,token,first.q("Q32").id,"A");
    await administer(first.event.id,"msacc",{action:"end"});
    await expect(vote(first.event.code,token,first.q("Q32").id,"B")).rejects.toThrow("gesloten");
    expect((await prisma.liveQuestion.findMany({where:{eventId:first.event.id,status:"open"}}))).toHaveLength(0);
    expect((await publicSnapshot(first.event.code)).panel).toBeNull();
    await administer(first.event.id,"msacc",{action:"reveal",question_id:first.q("Q32").id});
    expect((await resultExport(first.event.code)).questions[0].response_count).toBe(1);
  });
});
