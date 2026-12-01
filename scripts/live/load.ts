import { performance } from "node:perf_hooks";
import { writeFileSync, mkdirSync } from "node:fs";
// Run only against an explicitly isolated local HTTP server. This tests the real
// join/vote/read routes and cookies, not a fake in-memory counter.
async function main(){
  const origin=new URL(process.env.LIVE_LOAD_BASE_URL||"http://127.0.0.1:3100");
  if(!["127.0.0.1","localhost","[::1]"].includes(origin.hostname))throw new Error("Refusing non-local load target. Use a separate reviewed hosting load-test run.");
  const code=process.env.LIVE_LOAD_EVENT_CODE||"test-saaf-8dec";
  if(!/^test-[a-z0-9-]+$/.test(code))throw new Error("Refusing event without test- prefix.");
  const clients=Number(process.env.LIVE_LOAD_CLIENTS||250);
  const concurrency=Number(process.env.LIVE_LOAD_CONCURRENCY||50);
  if(!Number.isInteger(clients)||clients<1||clients>2000||!Number.isInteger(concurrency)||concurrency<1||concurrency>2000)throw new Error("Use 1–2000 clients and 1–2000 workers.");
  const base=origin.origin+"/api/live/"+code;
  const firstResponse=await fetch(base);const first=await firstResponse.json();
  if(!firstResponse.ok||first.question?.status!=="open")throw new Error("Prepare a synthetic event with an open question before the test.");
  const question=first.question;
  const startCount=question.response_count;
  const timings:number[]=[];const errors:string[]=[];let cursor=0;let completed=0;
  async function worker(){while(cursor<clients){const index=cursor++;try{
    const start=performance.now();
    const joined=await fetch(base+"/join",{method:"POST",headers:{Origin:origin.origin}});
    if(!joined.ok)throw new Error("join HTTP "+joined.status);
    const cookie=joined.headers.get("set-cookie")?.split(";")[0];if(!cookie)throw new Error("No guest cookie");
    const response=await fetch(base+"/vote",{method:"POST",headers:{Origin:origin.origin,"Content-Type":"application/json",Cookie:cookie},body:JSON.stringify({question_id:question.id,value:question.options[index%question.options.length].value})});
    if(!response.ok)throw new Error("vote HTTP "+response.status);
    const saved=await response.json();if(saved.question_id!==question.id)throw new Error("Wrong confirmation");
    // Each guest repeats the identical write: uniqueness must absorb retries.
    const repeat=await fetch(base+"/vote",{method:"POST",headers:{Origin:origin.origin,"Content-Type":"application/json",Cookie:cookie},body:JSON.stringify({question_id:question.id,value:saved.value})});
    if(!repeat.ok)throw new Error("retry HTTP "+repeat.status);
    timings.push(performance.now()-start);completed++;
  }catch(e){errors.push(e instanceof Error?e.message:"unknown");}}}
  const started=performance.now();await Promise.all(Array.from({length:Math.min(concurrency,clients)},worker));
  // Public snapshot cache has a one-second revalidation window.
  await new Promise(resolve=>setTimeout(resolve,2500));
  let last=await(await fetch(base)).json();
  if(last.question?.response_count<startCount+completed){await new Promise(resolve=>setTimeout(resolve,1500));last=await(await fetch(base)).json();}
  timings.sort((a,b)=>a-b);
  const expected=startCount+completed;const actual=last.question?.response_count;
  const report={generated_at:new Date().toISOString(),environment:"local HTTP rehearsal; hosting capacity NOT established",clients,concurrency,completed,errors:errors.length,error_samples:errors.slice(0,10),elapsed_ms:Math.round(performance.now()-started),journey_p50_ms:Math.round(timings[Math.floor(timings.length*.5)]||0),journey_p95_ms:Math.round(timings[Math.floor(timings.length*.95)]||0),expected_responses:expected,actual_responses:actual,duplicate_count:actual-expected,passed:errors.length===0&&actual===expected};
  mkdirSync(".live-test",{recursive:true});writeFileSync(".live-test/load-report.json",JSON.stringify(report,null,2)+"\n");console.log(JSON.stringify(report,null,2));if(!report.passed)process.exitCode=1;
}
main().catch(e=>{console.error(e instanceof Error?e.message:"Load test failed");process.exitCode=1;});
