import { readFileSync,readdirSync } from "node:fs";
import { join } from "node:path";
import seed from "../../src/lib/live/symposium-seed.json";
const root=".next/static/chunks";
function scripts(dir:string):string[]{return readdirSync(dir,{withFileTypes:true}).flatMap(entry=>entry.isDirectory()?scripts(join(dir,entry.name)):entry.name.endsWith(".js")?[join(dir,entry.name)]:[]);}
const leaks:string[]=[];
for(const path of scripts(root)){
  const bundle=readFileSync(path,"utf8");
  for(const question of seed.questions){
    const escaped=JSON.stringify(question.text).slice(1,-1);
    if(bundle.includes(question.text)||bundle.includes(escaped))leaks.push(path);
  }
}
if(leaks.length)throw new Error("Private symposium question bank found in browser bundle: "+[...new Set(leaks)].join(", "));
console.log("Client bundle guard passed: no private seed question bank in public JavaScript.");
