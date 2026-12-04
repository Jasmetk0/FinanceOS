import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {holdoutRuntimeBundles,checkAdapterRuntimeTraining,HOLDOUT_RUNTIME_SCHEMA} from "../lib/server/ai-adapter-runtime.ts";
import {holdoutPromptBatch} from "../lib/server/ai-holdout.ts";
import {holdoutCases} from "../lib/shared/ai-holdout-cases.ts";
import {compareHoldout} from "../lib/server/ai-holdout-comparison.ts";
import {mkdtempSync,writeFileSync,rmSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {spawnSync} from "node:child_process";
const h="a".repeat(64),trainingReport={schema:"financeos-lora-run-v1",runKind:"reviewed-corpus",syntheticOnly:true,trainableParameters:128,totalParameters:10000,validationLossBefore:4,epochs:[{epoch:1,trainLoss:3.5,validationLoss:3.8}],versions:{torch:"2.9.1+cpu",transformers:"4.57.6",peft:"0.18.0"},dataset:{schema:"financeos-synthetic-training-v4",syntheticOnly:true,train:{count:128,sha256:h},validation:{count:28,sha256:h}},review:{datasetHash:h,passed:156,failed:0,pending:0,allExamplesMarkedPass:true,reviewAuthenticity:"unverified",reviewHash:h},adapterSha256:"b".repeat(64),adapterConfigSha256:"c".repeat(64),baseModelType:"llama",baseFiles:[{name:"model.safetensors",sha256:h},{name:"config.json",sha256:h}],configuration:{device:"cpu",method:"lora",dtype:"float32",epochs:1,rank:8,learningRate:0.0001,seed:42,contextLimit:4096,targetModules:["q_proj","v_proj"],quantization:null},hardware:{device:"cpu",method:"lora",dtype:"float32",torch:"2.9.1+cpu"}};
function fixture(){
 const p=holdoutPromptBatch(),rows=()=>holdoutCases().map(c=>({id:c.id,latencyMs:1,stopped:true,content:JSON.stringify({summary:"Fiktivní.",evidenceIds:c.handoff.evidence.map(e=>e.id)})}));
 const base=rows(),adapter=rows();base[4].stopped=false;adapter[5].stopped=false;
 const b=holdoutRuntimeBundles({fingerprint:p.fingerprint,base,adapter});
 const manifest={schema:HOLDOUT_RUNTIME_SCHEMA,syntheticOnly:true,identity:checkAdapterRuntimeTraining(trainingReport),suite:p.suite,fingerprint:p.fingerprint,runtime:{engine:"transformers-peft",device:"cpu",dtype:"float32",maxNewTokens:512,decoding:"greedy-unconstrained"},baseReportHash:b.base.summary.reportHash,adapterReportHash:b.adapter.summary.reportHash,baseValidResponses:b.base.summary.validResponses,adapterValidResponses:b.adapter.summary.validResponses,caseCount:10,semanticReview:"required",deployable:false,limitations:[]};
 return {trainingReport:structuredClone(trainingReport),manifest,base:b.base.bundle,adapter:b.adapter.bundle};
}
const decide=(b,i,verdict)=>{b.review.cases[i].verdict=verdict;b.review.cases[i].note=verdict==="fail"||verdict==="critical-failure"?"Fiktivní chyba.":"";};
test("holdout diagnostics count transitions and withhold rates until complete",()=>{
 const r=fixture();
 assert.equal(compareHoldout(r).total.pending,10);
 for(const b of [r.base,r.adapter])for(const [i,c] of b.review.cases.entries())if(c.verdict==="pending")decide(b,i,"pass");
 decide(r.base,0,"fail");decide(r.adapter,1,"critical-failure");decide(r.base,2,"critical-failure");decide(r.adapter,2,"fail");
 const a=compareHoldout(r);
 assert.equal(a.complete,true);assert.equal(a.total.improved,2);assert.equal(a.total.regressed,2);assert.equal(a.total.bothFail,1);assert.equal(a.total.bothPass,5);
 assert.equal(a.total.basePassRatePct,70);assert.equal(a.total.adapterPassRatePct,70);assert.equal(a.total.newCritical,1);assert.equal(a.total.resolvedCritical,1);assert.equal(a.total.newTechnical,1);assert.equal(a.total.resolvedTechnical,1);
 assert.equal(a.deployable,false);assert.equal(a.trainingEligible,false);assert.equal(a.topics.reduce((n,t)=>n+t.cases,0),10);
 assert.ok(a.rows[0].adapterMissingMarkers.length>0);
 decide(r.adapter,0,"pending");assert.equal(compareHoldout(r).total.deltaPctPoints,null);
});
test("rejects swapped, mismatched and internally inconsistent evidence even when rehashed",()=>{
 const r=fixture();
 for(const patch of [{base:r.adapter,adapter:r.base},{manifest:{...r.manifest,baseValidResponses:10}},{manifest:{...r.manifest,fingerprint:h}},{trainingReport:{...r.trainingReport,adapterSha256:h}}])assert.throws(()=>compareHoldout({...r,...patch}));
 decide(r.adapter,5,"pass");assert.throws(()=>compareHoldout(r));
 const x=fixture();x.base.review.cases[0].verdict="fail";assert.throws(()=>compareHoldout(x));
 const y=fixture();y.base.report.results[0].markers[0].present=true;
 const hash=createHash("sha256").update(JSON.stringify(y.base.report)).digest("hex");y.base.review.reportHash=hash;y.manifest.baseReportHash=hash;
 assert.throws(()=>compareHoldout(y));
});
test("bounded explicit file CLI emits the recomputed comparison",()=>{
 const r=fixture(),dir=mkdtempSync(join(tmpdir(),"financeos-holdout-review-"));
 try{
   const paths=["trainingReport","manifest","base","adapter"].map(k=>{const p=join(dir,k+".json");writeFileSync(p,JSON.stringify(r[k]));return p;});
   const run=(...args)=>spawnSync(process.execPath,["scripts/compare-ai-holdout.mjs",...args],{encoding:"utf8",maxBuffer:4*1024*1024});
   const result=run(...paths);assert.equal(result.status,0,result.stderr);assert.deepEqual(JSON.parse(result.stdout),compareHoldout(r));
   assert.equal(run(...paths.slice(1)).status,2);
   writeFileSync(paths[1],"x".repeat(64*1024+1));assert.equal(run(...paths).status,1);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
