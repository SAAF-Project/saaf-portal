import { isolatedDatabaseUrl } from "./safe-db";
async function main() {
  process.env.DATABASE_URL=isolatedDatabaseUrl();
  process.env.DATABASE_POOL_MAX="1";
  const {createEvent,administer,presenterPanelTransition}=await import("../../src/lib/live/service");
  const {getLivePrisma}=await import("../../src/lib/prisma");
  const code=process.argv[2] ?? "test-panels-4dec";
  if (!/^test-[a-z0-9-]+$/.test(code)) throw new Error("Synthetic event required");
  try {
    const event=await createEvent("msacc",{code,title:"SAAF · synthetische panelrepetitie",sponsor:"Technische proef"});
    const codes=[...Array.from({length:3},(_,i)=>`R0${i+1}`),...Array.from({length:47},(_,i)=>`Q${String(i+1).padStart(2,"0")}`)];
    const questions=codes.map(code=>({sourceCode:"IM-"+code,type:["Q02","Q25","Q26","Q41"].includes(code) ? "scale" : "choice",
      text:["Q25","Q26"].includes(code) ? "Synthetische schaalvraag" : `${code}: Welk antwoord past bij deze technische proef?`,
      scaleMin:1,scaleMax:5,unknownOption:["Q02","Q41"].includes(code),
      options:[{value:"A",label:"Zelf bouwen"},{value:"B",label:"Samen ontwikkelen"},{value:"C",label:"Bestaande oplossing gebruiken"},{value:"D",label:"Weet ik nog niet"}]}));
    await administer(event.id,"msacc",{action:"import_imran",questions});
    await administer(event.id,"msacc",{action:"publish"});
    await presenterPanelTransition(code,"technology-panel","open_panel");
    console.log(JSON.stringify({code,event_id:event.id,scope:"synthetic local rehearsal only"}));
  } finally {await getLivePrisma().$disconnect();}
}
main().catch(error=>{console.error(error instanceof Error ? error.message : "Failed");process.exitCode=1;});
