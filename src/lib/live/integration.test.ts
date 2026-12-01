import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { commitment } from "./security";
let prisma: PrismaClient;
vi.mock("@/lib/prisma",()=>({getLivePrisma:()=>prisma}));
import { administer, adminSnapshot, createEvent, exportCsv, join, mine, publicSnapshot, resultExport, vote, presenterStatus, presenterTransition, saveProfile, privateIntakeExport } from "./service";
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
  await db.exec([readFileSync("prisma/migrations/202611150001_saaf_live/migration.sql","utf8"), readFileSync("prisma/migrations/202612010001_saaf_presenter/migration.sql","utf8")].join("\n"));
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
  it("imports all source codes and reveals multi-select counts against people who answered", async () => {
    const event=await createEvent("msacc",{code:"test-imran",title:"Imran rehearsal"});
    await administer(event.id,"msacc",{action:"import_imran",questions:testBank});
    const questions=(await adminSnapshot(event.id,"msacc")).event.questions;
    expect(questions).toHaveLength(50);
    expect(questions.filter(q=>q.type==="multi")).toHaveLength(9);
    expect(questions.find(q=>q.sourceCode==="IM-Q37")?.options).toHaveLength(10);
    expect(questions.find(q=>q.sourceCode==="IM-Q25")?.text).toBe(questions.find(q=>q.sourceCode==="IM-Q26")?.text);
    await administer(event.id,"msacc",{action:"publish"});
    const id=questions.find(q=>q.sourceCode==="IM-Q45")!.id;
    const token=await join(event.code,undefined,"test");
    const other=await join(event.code,undefined,"test");
    await presenterTransition(event.code,"IM-Q45","open");
    await presenterTransition(event.code,"IM-Q45","open");
    await expect(vote(event.code,token,id,["A","B","C","D"])).rejects.toThrow();
    await vote(event.code,token,id,["B","A"]);
    await vote(event.code,token,id,["A","B"]);
    await vote(event.code,other,id,["A","C"]);
    expect((await publicSnapshot(event.code)).question).toMatchObject({response_count:2,counts:null});
    expect((await mine(event.code,token)).answers[0].value).toEqual(["A","B"]);
    await presenterTransition(event.code,"IM-Q45","close");
    expect((await resultExport(event.code)).questions).toHaveLength(0);
    await presenterTransition(event.code,"IM-Q45","reveal");
    expect((await resultExport(event.code)).questions[0]).toMatchObject({source_code:"IM-Q45",response_count:2});
    const result=(await publicSnapshot(event.code)).question!;
    expect(result.counts?.slice(0,3).map(o=>o.count)).toEqual([2,1,1]);
  });
  it("keeps profiles and private questions away from public and Presenter results", async () => {
    const event=await createEvent("msacc",{code:"test-private",title:"Private rehearsal",operators:["operator"]});
    await administer(event.id,"msacc",{action:"import_imran",questions:testBank});
    await administer(event.id,"msacc",{action:"publish"});
    const token=await join(event.code,undefined,"test");
    const profile={email:"fixture@example.invalid"};
    await expect(saveProfile(event.code,token,profile)).rejects.toThrow("staat uit");
    await expect(presenterTransition(event.code,"IM-Q06","open")).rejects.toThrow("vrijgegeven");
    vi.stubEnv("LIVE_PRIVATE_INTAKE","1");
    try {
      await administer(event.id,"msacc",{action:"set_private_notice",notice:"Synthetische gegevens voor een afgeschermde proef."});
      await saveProfile(event.code,token,profile);
      await presenterTransition(event.code,"IM-Q06","open");
      const guest=await mine(event.code,token);
      expect(guest.private_question?.text).toContain("budget");
      expect(await publicSnapshot(event.code)).toMatchObject({question:null,participant_prompt:true});
      expect(await presenterStatus(event.code,"IM-Q06")).toMatchObject({question:null,participant_only:true});
      await vote(event.code,token,guest.private_question!.id,"A");
      await presenterTransition(event.code,"IM-Q06","close");
      await expect(presenterTransition(event.code,"IM-Q06","reveal")).rejects.toThrow("Afgeschermde");
      expect((await resultExport(event.code)).questions).toEqual([]);
      await expect(privateIntakeExport(event.id,"operator")).rejects.toThrow("Geen toegang");
      expect((await privateIntakeExport(event.id,"msacc")).participants[0]).toMatchObject({
        profile,answers:[{question_id:"IM-Q06",value:"A"}],
      });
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
  it("retries update one vote and closed questions reject late writes",async()=>{
    const {event,question}=await fixture("choice");await administer(event.id,"msacc",{action:"open",question_id:question.id});
    const token=await join(event.code,undefined,"local-test");expect(await join(event.code,token,"local-test")).toBe(token);
    await vote(event.code,token,question.id,"A");await vote(event.code,token,question.id,"A");await vote(event.code,token,question.id,"B");
    expect(await prisma.liveResponse.count({where:{questionId:question.id}})).toBe(1);
    expect((await mine(event.code,token)).answers[0].value).toBe("B");
    await administer(event.id,"msacc",{action:"close",question_id:question.id});
    await expect(vote(event.code,token,question.id,"A")).rejects.toThrow("gesloten");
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
  it("prevents a second open question, unsafe reveal and reopening",async()=>{
    const {event,question}=await fixture("choice");const second=await administer(event.id,"msacc",{action:"add_question",question:{...base,type:"choice"}}) as {id:string};
    await administer(event.id,"msacc",{action:"open",question_id:question.id});
    await expect(administer(event.id,"msacc",{action:"open",question_id:second.id})).rejects.toThrow("Sluit eerst");
    await expect(administer(event.id,"msacc",{action:"reveal",question_id:question.id})).rejects.toThrow("Sluit de vraag");
    await administer(event.id,"msacc",{action:"close",question_id:question.id});await administer(event.id,"msacc",{action:"open",question_id:second.id});
    await expect(administer(event.id,"msacc",{action:"reveal",question_id:question.id})).rejects.toThrow("Sluit eerst");
    await expect(administer(event.id,"msacc",{action:"open",question_id:question.id})).rejects.toThrow("één keer");
  });
  it("copy keeps questions but drops participants, results and AI commits",async()=>{
    const {event,question}=await fixture();await administer(event.id,"msacc",{action:"commit_ai",question_id:question.id,answer:"A",source:"synthetic-run"});
    const copied=await administer(event.id,"msacc",{action:"copy",code:"test-copy",title:"Next meeting"}) as {id:string};
    const {event:copy}=await adminSnapshot(copied.id,"msacc");expect(copy.status).toBe("draft");expect(copy.questions).toHaveLength(1);expect(copy.questions[0].aiCommitment).toBeNull();expect(copy._count.participants).toBe(0);expect(copy.questions[0]._count.responses).toBe(0);
  });
  it("ending closes votes but still permits revealing the final result",async()=>{
    const {event,question}=await fixture("choice");await administer(event.id,"msacc",{action:"open",question_id:question.id});const token=await join(event.code,undefined,"test");await vote(event.code,token,question.id,"A");
    await administer(event.id,"msacc",{action:"end"});await expect(vote(event.code,token,question.id,"B")).rejects.toThrow("niet meer actief");await expect(join(event.code,undefined,"test")).rejects.toThrow("afgelopen");await administer(event.id,"msacc",{action:"reveal",question_id:question.id});expect((await resultExport(event.code)).questions[0].response_count).toBe(1);
  });
});
