import assert from "node:assert/strict";
async function main(){
  const base=new URL(process.env.LIVE_LOAD_BASE_URL||"http://127.0.0.1:3100");
  if(!["127.0.0.1","localhost","[::1]"].includes(base.hostname))throw new Error("Local test only");
  const code=process.env.LIVE_LOAD_EVENT_CODE||"test-saaf-8dec";
  if(!code.startsWith("test-"))throw new Error("Synthetic event required");
  const url=base.origin+"/api/live/"+code;
  const initial=await fetch(url);assert.equal(initial.status,200);const snapshot=await initial.json();assert.ok(snapshot.question);assert.ok(!Object.hasOwn(snapshot.question,"correct_answer"));assert.ok(!Object.hasOwn(snapshot.question,"ai_answer"));
  const cached=await fetch(url,{headers:{"If-None-Match":initial.headers.get("etag")!}});assert.equal(cached.status,304);
  assert.equal((await fetch(url+"/join",{method:"POST"})).status,403);
  assert.equal((await fetch(url+"/join",{method:"POST",headers:{Origin:"https://attacker.invalid"}})).status,403);
  assert.equal((await fetch(url+"/vote",{method:"POST",headers:{Origin:base.origin,"Content-Type":"application/json"},body:JSON.stringify({question_id:snapshot.question.id,value:"1"})})).status,401);
  assert.equal((await fetch(url+"/vote",{method:"POST",headers:{Origin:base.origin,"Content-Type":"application/json"},body:"{broken"})).status,400);
  assert.equal((await fetch(base.origin+"/api/admin/live")).status,401);
  assert.equal((await fetch(url+"/export")).status,401);
  assert.equal((await fetch(base.origin+"/api/live/test-missing")).status,404);
  console.log("9 HTTP boundary checks passed: public snapshot/ETag, same-origin writes, guest auth, JSON, admin auth, private export and missing event.");
}
main().catch(e=>{console.error(e instanceof Error?e.message:"HTTP check failed");process.exitCode=1;});
