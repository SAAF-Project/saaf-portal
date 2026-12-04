import { isolatedDatabaseUrl } from "./safe-db";
async function main(){
  process.env.DATABASE_URL=isolatedDatabaseUrl();
  const code=process.argv[2]||"test-saaf-8dec";const action=process.argv[3];const position=Number(process.argv[4]||1)-1;
  if(!code.startsWith("test-")||!["close","reveal","open","end"].includes(action)||!Number.isInteger(position)||position<0)throw new Error("Usage: control-test test-<code> open|close|reveal|end <question-number>");
  const {getPrisma}=await import("../../src/lib/prisma");const {administer,resultExport}=await import("../../src/lib/live/service");
  try{
    const event=await getPrisma().liveEvent.findUniqueOrThrow({where:{code}});
    const question=await getPrisma().liveQuestion.findUniqueOrThrow({where:{eventId_position:{eventId:event.id,position}}});
    await administer(event.id,"msacc",{action,question_id:question.id});
    console.log(JSON.stringify(await resultExport(code),null,2));
  }finally{await getPrisma().$disconnect();}
}
main().catch(e=>{console.error(e instanceof Error?e.message:"Failed");process.exitCode=1;});
