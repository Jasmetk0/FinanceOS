import test from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {evaluationCases} from "../lib/shared/ai-evaluation-cases.ts";
import {runModelExperiment,parseExperimentRequest} from "../lib/server/ai-experiment-runner.ts";
import {prepareStudioBundle} from "../lib/server/ai-evaluation-studio.ts";
const raw={models:["alpha:1","beta:1"],repeats:2,variant:"baseline",confirmed:true};
const installed=[{name:"alpha:1",digest:"a".repeat(64),size:10},{name:"beta:1",digest:"b".repeat(64),size:20}];
function fixture({drift=false,alias=false,technical=false}={}){
 let inference=0;
 const order=[],cases=evaluationCases();
 const fetcher=async(url,init)=>{
   assert.ok(url==="http://127.0.0.1:11434/api/tags"||url==="http://127.0.0.1:11434/api/chat");
   if(url.endsWith("/api/tags")){
     const models=installed.map(m=>({...m}));
     if(alias)models[1].digest=models[0].digest;
     if(drift&&inference>=1)models[0].digest="c".repeat(64);
     return Response.json({models});
   }
   const body=JSON.parse(init.body),c=cases[inference%cases.length];
   assert.ok(body.messages[0].content.startsWith(JSON.stringify(c.handoff,null,2)));
   order.push(body.model);inference++;
   if(technical&&inference===1)return new Response("bad",{status:503});
   return Response.json({model:body.model,done:true,done_reason:"stop",message:{role:"assistant",content:JSON.stringify({summary:"Fiktivní odpověď "+inference+".",evidenceIds:c.handoff.evidence.map(e=>e.id)})}});
 };
 return {fetcher,order};
}
test("strict fixed request; sequential rotated complete runs with pending studio review",async()=>{
 const mock=fixture({technical:true}),progress=[];
 const result=await runModelExperiment(raw,mock.fetcher,undefined,p=>progress.push(p));
 assert.equal(result.manifest.totalCases,160);
 assert.equal(result.manifest.completedCases,160);
 assert.equal(result.bundles.length,4);
 assert.deepEqual(result.manifest.runs.map(r=>r.model),["alpha:1","beta:1","beta:1","alpha:1"]);
 assert.deepEqual(mock.order.filter((_,i)=>i%40===0),["alpha:1","beta:1","beta:1","alpha:1"]);
 assert.equal(result.manifest.runs[0].validResponses,39);
 assert.equal(result.manifest.distinctReportHashes,true);
 assert.equal(progress.length,160);
 for(const bundle of result.bundles){
   const {summary}=prepareStudioBundle({action:"validate",bundle});
   assert.equal(summary.semantic.passed,0);
   assert.equal(summary.semantic.pending+summary.semantic.technical,40);
 }
 for(const patch of [{models:["alpha:1","alpha:1"]},{models:["cloud:1","beta:1"]},{repeats:1},{variant:"unknown"},{confirmed:false},{extra:true}])assert.equal(parseExperimentRequest({...raw,...patch}),null);
});
test("abort on changed identity, alias or cancellation without complete result",async()=>{
 const changed=fixture({drift:true});
 await assert.rejects(runModelExperiment(raw,changed.fetcher));
 assert.equal(changed.order.length,1);
 const aliased=fixture({alias:true});
 await assert.rejects(runModelExperiment(raw,aliased.fetcher));assert.equal(aliased.order.length,0);
 const controller=new AbortController(),mock=fixture();
 await assert.rejects(runModelExperiment(raw,mock.fetcher,controller.signal,()=>controller.abort()));
 assert.equal(mock.order.length,1);
});
test("CLI rejects missing explicit confirmation or invalid count before inference",()=>{
 const script="scripts/run-ai-experiment.mjs";
 for(const args of [[],["--synthetic-offline-confirmed","--repeats","1","--prompt","baseline","--output","unused","alpha:1","beta:1"]]){
   const out=spawnSync(process.execPath,[script,...args],{encoding:"utf8"});
   assert.equal(out.status,2);assert.equal(out.stdout,"");
 }
});
