import { readFileSync } from "node:fs";
import { isolatedDatabaseUrl } from "./safe-db";
import { symposiumQuestions } from "../../src/lib/live/symposium";
async function main() {
  process.env.DATABASE_URL=isolatedDatabaseUrl();
  const { createEvent,administer }=await import("../../src/lib/live/service");
  const { getPrisma }=await import("../../src/lib/prisma");
  try {
    const code=process.argv[2]||"test-saaf-8dec";
    if(!code.startsWith("test-"))throw new Error("Rehearsal codes must begin with test-.");
    const event=await createEvent("msacc",{title:"SAAF Live — synthetische repetitie",code,sponsor:"NOREA"});
    const presenter = process.argv.includes("--presenter");
    if (presenter) {
      const file=process.argv[process.argv.indexOf("--presenter")+1];
      if (!file) throw new Error("Geef na --presenter het private JSON-bestand van de vraagbank op.");
      await administer(event.id,"msacc",{action:"import_imran",questions:JSON.parse(readFileSync(file,"utf8"))});
    }
    else for(const question of symposiumQuestions)await administer(event.id,"msacc",{action:"add_question",question});
    await administer(event.id,"msacc",{action:"publish"});
    if (!presenter) {
      const first=await getPrisma().liveQuestion.findFirstOrThrow({where:{eventId:event.id},orderBy:{position:"asc"}});
      await administer(event.id,"msacc",{action:"open",question_id:first.id});
    }
    console.log(JSON.stringify({event_id:event.id,code,guest:"/live/"+code,screen:"/live/"+code+"/screen",admin:"/admin/live/"+event.id}));
  } finally {await getPrisma().$disconnect();}
}
main().catch(e=>{console.error(e instanceof Error?e.message:"Failed");process.exitCode=1;});
