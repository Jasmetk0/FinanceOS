import { execFileSync } from "node:child_process";
import { readFileSync,writeFileSync,appendFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

function sha(value,label){
 if(typeof value!=="string"||!/^[a-f0-9]{40}$/.test(value))throw Error("Invalid "+label+" SHA");
 return value;
}
export function buildRevisionEvidence({env,event,checkout,parents}){
 const tested=sha(checkout,"checkout");
 if(tested!==sha(env.GITHUB_SHA,"workflow"))throw Error("Checkout does not match workflow SHA");
 const evidence={schema:1,event:env.GITHUB_EVENT_NAME,workflow:env.GITHUB_WORKFLOW,runId:env.GITHUB_RUN_ID,runAttempt:env.GITHUB_RUN_ATTEMPT,testedRevision:tested,prNumber:null,headRevision:tested,baseRevision:null,benchmarkBaseline:null};
 if(env.GITHUB_EVENT_NAME==="pull_request"){
   const pr=event?.pull_request;
   if(!Number.isSafeInteger(pr?.number)||pr.number<1)throw Error("Missing PR number");
   evidence.prNumber=pr.number;
   evidence.headRevision=sha(pr.head?.sha,"PR head");
   evidence.baseRevision=sha(pr.base?.sha,"PR base");
   if(parents.length!==2||parents[0]!==evidence.baseRevision||parents[1]!==evidence.headRevision)
     throw Error("Tested merge commit does not match event base and head");
 }else if(!["push","workflow_dispatch"].includes(env.GITHUB_EVENT_NAME))throw Error("Unsupported workflow event");
 if(env.BASE_SHA)evidence.benchmarkBaseline=sha(env.BASE_SHA,"production baseline");
 if(env.RISK_BASE_SHA){
   if(evidence.benchmarkBaseline!==null)throw Error("Ambiguous benchmark baseline");
   evidence.benchmarkBaseline=sha(env.RISK_BASE_SHA,"risk baseline");
 }
 if(env.BASE_SHA&&evidence.baseRevision&&evidence.benchmarkBaseline!==evidence.baseRevision)throw Error("Production baseline does not match PR base");
 return evidence;
}
function git(...args){return execFileSync("git",args,{encoding:"utf8"}).trim();}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const checkout=git("rev-parse","HEAD");
 // Read raw parents: shallow checkout may hide parents in git log.
 const parents=git("cat-file","-p",checkout).split("\n\n")[0].split(/\r?\n/).filter(line=>line.startsWith("parent ")).map(line=>line.slice(7));
 const event=JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH,"utf8"));
 const evidence=buildRevisionEvidence({env:process.env,event,checkout,parents});
 writeFileSync("revision-evidence.json",JSON.stringify(evidence,null,2)+"\n",{flag:"wx"});
 if(process.env.GITHUB_STEP_SUMMARY)appendFileSync(process.env.GITHUB_STEP_SUMMARY,"## Tested revision\n\n"+["testedRevision","headRevision","baseRevision","benchmarkBaseline"].map(key=>"- "+key+": "+(evidence[key]??"n/a")).join("\n")+"\n\n");
}
