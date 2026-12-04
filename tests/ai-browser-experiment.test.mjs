import test from "node:test";
import assert from "node:assert/strict";
import {browserExperimentPlan,runBrowserExperiment,parseExperimentCheckpoint,validateExperimentCheckpoint} from "../lib/shared/ai-browser-experiment.ts";
import {benchmarkManifest} from "../lib/server/ai-benchmark-case.ts";
import {prepareStudioBundle} from "../lib/server/ai-evaluation-studio.ts";
import {evaluationCases} from "../lib/shared/ai-evaluation-cases.ts";
const models=[{name:"alpha:1",digest:"a".repeat(64),sizeBytes:10},{name:"beta:1",digest:"b".repeat(64),sizeBytes:20}];
const manifest=benchmarkManifest(),cases=evaluationCases();
function fixture({drift=false}={}){
 let count=0;const order=[];
 const fetcher=async(path,init)=>{
   if(path==="/api/analyst/models")return Response.json({schema:"financeos-model-inventory-v1",models:models.map((m,i)=>drift&&count>0&&i===0?{...m,digest:"c".repeat(64)}:m),excludedCount:0});
   const body=JSON.parse(init.body);
   if(path==="/api/analyst/evaluation-studio")return Response.json(prepareStudioBundle(body));
   assert.equal(path,"/api/analyst/benchmark");const c=cases[count%cases.length];assert.equal(body.caseId,c.id);assert.equal(body.confirmed,true);
   const chosen=models.find(m=>m.name===body.model);assert.equal(body.digest,chosen.digest);
   order.push(body.model);count++;
   return Response.json({suite:manifest.suite,fingerprint:manifest.fingerprint,prompt:manifest.prompts[0],model:body.model,digest:body.digest,result:{id:c.id,topic:c.handoff.question.id,latencyMs:count,transport:"valid",summary:"Fiktivní.",markers:c.markers.map(m=>({...m,present:false})),rubric:c.rubric,critical:c.critical,semanticReview:"pending"}});
 };
 return {fetcher,order};
}
test("browser batch rotates candidates and returns complete server-prepared pending reviews",async()=>{
 const mock=fixture(),progress=[];
 const b=await runBrowserExperiment(models,2,"baseline",manifest,new AbortController().signal,p=>progress.push(p),mock.fetcher);
 assert.equal(b.length,4);assert.deepEqual(b.map(x=>x.report.model),["alpha:1","beta:1","beta:1","alpha:1"]);
 assert.equal(progress.length,160);assert.equal(progress.at(-1).completed,160);
 assert.ok(b.every(x=>x.review.cases.every(c=>c.verdict==="pending")));
 for(const x of b)prepareStudioBundle({action:"validate",bundle:x});
});
test("invalid plans, drift and cancellation fail without a completed batch",async()=>{
 assert.throws(()=>browserExperimentPlan([models[0]],2));
 assert.throws(()=>browserExperimentPlan([models[0],{...models[1],digest:"sha256:"+models[0].digest}],2));
 assert.throws(()=>browserExperimentPlan(models,6));
 const controller=new AbortController(),mock=fixture();
 await assert.rejects(runBrowserExperiment(models,2,"baseline",manifest,controller.signal,()=>controller.abort(),mock.fetcher));
 assert.equal(mock.order.length,1);
 const changed=fixture({drift:true});
 await assert.rejects(runBrowserExperiment(models,2,"baseline",manifest,new AbortController().signal,()=>{},changed.fetcher));
 assert.equal(changed.order.length,40);
});

test("checkpoint resumes only whole verified run prefix; rejects altered identity or review",async()=>{
 const controller=new AbortController(),first=fixture();let saved;
 await assert.rejects(runBrowserExperiment(models,2,"baseline",manifest,controller.signal,()=>{},first.fetcher,undefined,c=>{saved=c;controller.abort();}));
 assert.equal(first.order.length,40);assert.equal(saved.bundles.length,1);
 const restored=JSON.parse(JSON.stringify(saved));
 assert.deepEqual(parseExperimentCheckpoint(restored,manifest),saved);
 const second=fixture(),progress=[];
 const b=await runBrowserExperiment(models,2,"baseline",manifest,new AbortController().signal,p=>progress.push(p),second.fetcher,restored);
 assert.equal(second.order.length,120);assert.equal(progress[0].completed,41);
 assert.deepEqual(b.map(x=>x.report.model),["alpha:1","beta:1","beta:1","alpha:1"]);
 assert.deepEqual(b[0],saved.bundles[0]);
 assert.throws(()=>parseExperimentCheckpoint({...restored,fingerprint:"bad"},manifest));
 const edited=structuredClone(restored);edited.bundles[0].review.cases[0].verdict="pass";
 assert.throws(()=>parseExperimentCheckpoint(edited,manifest));
 const forged=structuredClone(restored);forged.bundles[0].review.reportHash="f".repeat(64);
 await assert.rejects(validateExperimentCheckpoint(forged,manifest,new AbortController().signal,fixture().fetcher));
});
