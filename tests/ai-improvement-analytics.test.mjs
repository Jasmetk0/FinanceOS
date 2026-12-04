import test from "node:test";
import assert from "node:assert/strict";
import {adapterRuntimePrompts,adapterRuntimeBundles,checkAdapterRuntimeTraining,ADAPTER_RUNTIME_SCHEMA} from "../lib/server/ai-adapter-runtime.ts";
import {compareAdapterImprovement} from "../lib/server/ai-improvement-analytics.ts";
import {evaluationCases} from "../lib/shared/ai-evaluation-cases.ts";
const h="a".repeat(64),report={schema:"financeos-lora-run-v1",runKind:"reviewed-corpus",syntheticOnly:true,trainableParameters:128,totalParameters:10000,validationLossBefore:4,epochs:[{epoch:1,trainLoss:3.5,validationLoss:3.8}],versions:{torch:"2.9.1+cpu",transformers:"4.57.6",peft:"0.18.0"},dataset:{schema:"financeos-synthetic-training-v4",syntheticOnly:true,train:{count:128,sha256:h},validation:{count:28,sha256:h}},review:{datasetHash:h,passed:156,failed:0,pending:0,allExamplesMarkedPass:true,reviewAuthenticity:"unverified"},adapterSha256:"b".repeat(64),adapterConfigSha256:"c".repeat(64),baseModelType:"llama",baseFiles:[{name:"model.safetensors",sha256:h},{name:"config.json",sha256:h}],configuration:{device:"cpu",method:"lora",dtype:"float32",epochs:1,rank:8,learningRate:0.0001,seed:42,contextLimit:4096,targetModules:["q_proj","v_proj"],quantization:null},hardware:{device:"cpu",method:"lora",dtype:"float32",torch:"2.9.1+cpu"}};
function fixture(){
 const p=adapterRuntimePrompts(),rows=()=>evaluationCases().map(c=>({id:c.id,latencyMs:1,stopped:true,content:JSON.stringify({summary:"Fiktivní.",evidenceIds:c.handoff.evidence.map(e=>e.id)})}));
 const base=rows(),adapter=rows();base[4].stopped=false;adapter[5].stopped=false;
 const b=adapterRuntimeBundles({fingerprint:p.fingerprint,base,adapter});
 const manifest={schema:ADAPTER_RUNTIME_SCHEMA,syntheticOnly:true,identity:checkAdapterRuntimeTraining(report),suite:p.suite,fingerprint:p.fingerprint,runtime:{engine:"transformers-peft",device:"cpu",dtype:"float32",maxNewTokens:512,decoding:"greedy-unconstrained"},baseReportHash:b.base.summary.reportHash,adapterReportHash:b.adapter.summary.reportHash,baseValidResponses:b.base.summary.validResponses,adapterValidResponses:b.adapter.summary.validResponses,caseCount:40,semanticReview:"required",deployable:false,limitations:[]};
 return {trainingReport:report,manifest,base:b.base.bundle,adapter:b.adapter.bundle};
}
test("paired review distinguishes improvement, regression and critical/technical transitions",()=>{
 const r=fixture();
 for(const b of [r.base,r.adapter])for(const c of b.review.cases)if(c.verdict==="pending")c.verdict="pass";
 r.base.review.cases[0].verdict="fail";r.adapter.review.cases[1].verdict="critical-failure";
 r.base.review.cases[2].verdict="critical-failure";r.adapter.review.cases[2].verdict="fail";
 const a=compareAdapterImprovement(r);
 assert.equal(a.complete,true);assert.equal(a.deployable,false);
 assert.equal(a.total.improved,2);assert.equal(a.total.regressed,2);assert.equal(a.total.bothFail,1);assert.equal(a.total.bothPass,35);
 assert.equal(a.total.newCritical,1);assert.equal(a.total.resolvedCritical,1);assert.equal(a.total.newTechnical,1);
 assert.equal(a.total.deltaPctPoints,0);assert.equal(a.total.basePassRatePct,92.5);assert.equal(a.total.adapterPassRatePct,92.5);
 assert.equal(a.topics.reduce((n,t)=>n+t.cases,0),40);
 r.adapter.review.cases[0].verdict="pending";
 const pending=compareAdapterImprovement(r);
 assert.equal(pending.complete,false);assert.equal(pending.total.pending,1);assert.equal(pending.total.deltaPctPoints,null);assert.equal(pending.total.improved,1);
});
test("reject swapped, mismatched manifest, training identity, report hash and technical override",()=>{
 const r=fixture();
 for(const patch of [{base:r.adapter,adapter:r.base},{manifest:{...r.manifest,baseReportHash:"f".repeat(64)}},{manifest:{...r.manifest,baseValidResponses:40}},{manifest:{...r.manifest,identity:{...r.manifest.identity,rank:2}}},{trainingReport:{...report,adapterSha256:h}},{adapter:{...r.adapter,modelDigest:h}}])assert.throws(()=>compareAdapterImprovement({...r,...patch}));
 r.adapter.review.cases[5].verdict="pass";assert.throws(()=>compareAdapterImprovement(r));
});
