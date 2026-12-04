import test from "node:test";
import assert from "node:assert/strict";
import {adapterRuntimePrompts,adapterRuntimeBundles,checkAdapterRuntimeTraining,ADAPTER_RUNTIME_SCHEMA} from "../lib/server/ai-adapter-runtime.ts";
import {compareAdapterImprovement} from "../lib/server/ai-improvement-analytics.ts";
import {evaluationCases} from "../lib/shared/ai-evaluation-cases.ts";
import {assessDevelopmentCandidate} from "../lib/server/ai-release-gate.ts";
import {assessCombinedReadiness} from "../lib/server/ai-combined-readiness.ts";
import {compareSweepCenter} from "../lib/server/ai-sweep-center.ts";
import {holdoutCases} from "../lib/shared/ai-holdout-cases.ts";
import {holdoutPromptBatch} from "../lib/server/ai-holdout.ts";
import {holdoutRuntimeBundles,HOLDOUT_RUNTIME_SCHEMA} from "../lib/server/ai-adapter-runtime.ts";
import {trainingQuality,trainingReviewTemplate,trainingReviewIdentity} from "../lib/server/ai-training-quality.ts";
const h="a".repeat(64),report={schema:"financeos-lora-run-v1",runKind:"reviewed-corpus",syntheticOnly:true,trainableParameters:128,totalParameters:10000,validationLossBefore:4,epochs:[{epoch:1,trainLoss:3.5,validationLoss:3.8}],versions:{torch:"2.9.1+cpu",transformers:"4.57.6",peft:"0.18.0"},dataset:{schema:"financeos-synthetic-training-v4",syntheticOnly:true,train:{count:128,sha256:h},validation:{count:28,sha256:h}},review:{datasetHash:h,passed:156,failed:0,pending:0,allExamplesMarkedPass:true,reviewAuthenticity:"unverified"},adapterSha256:"b".repeat(64),adapterConfigSha256:"c".repeat(64),baseModelType:"llama",baseFiles:[{name:"model.safetensors",sha256:h},{name:"config.json",sha256:h}],configuration:{device:"cpu",method:"lora",dtype:"float32",epochs:1,rank:8,learningRate:0.0001,seed:42,contextLimit:4096,targetModules:["q_proj","v_proj"],quantization:null},hardware:{device:"cpu",method:"lora",dtype:"float32",torch:"2.9.1+cpu"}};
function fixture(technical=true){
 const p=adapterRuntimePrompts(),rows=()=>evaluationCases().map(c=>({id:c.id,latencyMs:1,stopped:true,content:JSON.stringify({summary:"Fiktivní.",evidenceIds:c.handoff.evidence.map(e=>e.id)})}));
 const base=rows(),adapter=rows();if(technical){base[4].stopped=false;adapter[5].stopped=false;}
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

function gateFixture(){
 const comparison=fixture(false),q=trainingQuality(),trainingReview=trainingReviewTemplate();
 for(const c of trainingReview.cases)c.verdict="pass";
 const trainingReport={...comparison.trainingReport,dataset:q.manifest,review:trainingReviewIdentity(trainingReview)};
 comparison.trainingReport=trainingReport;
 comparison.manifest.identity=checkAdapterRuntimeTraining(trainingReport);
 for(const b of [comparison.base,comparison.adapter])for(const c of b.review.cases)c.verdict="pass";
 comparison.base.review.cases[0].verdict="fail";
 const fileCheck={schema:"financeos-model-file-check-v1",trainingReport,observedBaseFiles:trainingReport.baseFiles,observedAdapterSha256:trainingReport.adapterSha256,observedAdapterConfigSha256:trainingReport.adapterConfigSha256,configMatch:"matched",modelLoaded:false,deployable:false};
 return {comparison,fileCheck,trainingReview};
}
test("development gate recomputes all evidence and never authorizes deployment",()=>{
 const r=gateFixture(),a=assessDevelopmentCandidate(r);
 assert.equal(a.developmentEligible,true);assert.equal(a.deployable,false);
 assert.equal(a.checks.length,10);assert.equal(a.blockers.length,0);assert.equal(a.productionBlockers.length,3);
 assert.deepEqual(assessDevelopmentCandidate(r),a);
 r.comparison.adapter.review.cases[1].verdict="critical-failure";
 const b=assessDevelopmentCandidate(r);assert.equal(b.developmentEligible,false);assert.ok(b.blockers.includes("critical"));assert.ok(b.blockers.includes("regressions"));
 r.comparison.adapter.review.cases[1].verdict="pending";
 const c=assessDevelopmentCandidate(r);assert.ok(c.blockers.includes("paired-review"));assert.ok(c.blockers.includes("pass-rate"));
 r.comparison.adapter.review.cases[1].verdict="pass";r.comparison.base.review.cases[0].verdict="pass";
 assert.ok(assessDevelopmentCandidate(r).blockers.includes("improvements"));
 r.trainingReview.cases[0].verdict="pending";
 assert.ok(assessDevelopmentCandidate(r).blockers.includes("training-review"));
});
test("gate refuses stale or forged evidence and exact manifest identity mismatch",()=>{
 const r=gateFixture();
 for(const change of [{fileCheck:{...r.fileCheck,observedAdapterConfigSha256:h}},{trainingReview:{...r.trainingReview,datasetHash:h}},{comparison:{...r.comparison,manifest:{...r.comparison.manifest,identity:{...r.comparison.manifest.identity,baseIdentity:h}}}},{comparison:{...r.comparison,trainingReport:{...r.comparison.trainingReport,baseFiles:[{name:"config.json",sha256:h},{name:"model.safetensors",sha256:"f".repeat(64)}]}}},{developmentEligible:true}])assert.throws(()=>assessDevelopmentCandidate({...r,...change}));
 const changed={...r.comparison.trainingReport,dataset:{...r.comparison.trainingReport.dataset,train:{...r.comparison.trainingReport.dataset.train,sha256:h}}};
 const comparison={...r.comparison,trainingReport:changed,manifest:{...r.comparison.manifest,identity:checkAdapterRuntimeTraining(changed)}};
 assert.ok(assessDevelopmentCandidate({...r,comparison,fileCheck:{...r.fileCheck,trainingReport:changed}}).blockers.includes("current-corpus"));
});

test("gate requires exact canonical review identity and blocks legacy unbound reports",()=>{
 const r=gateFixture();
 r.trainingReview.cases[0].note="An alternative all-pass review";
 const a=assessDevelopmentCandidate(r);
 assert.ok(a.blockers.includes("training-review-binding"));assert.equal(a.developmentEligible,false);assert.equal(a.deployable,false);
 const legacy=gateFixture(),trainingReport=structuredClone(legacy.comparison.trainingReport);
 delete trainingReport.review.reviewHash;
 legacy.comparison.trainingReport=trainingReport;
 legacy.comparison.manifest.identity=checkAdapterRuntimeTraining(trainingReport);
 legacy.fileCheck.trainingReport=trainingReport;
 assert.ok(assessDevelopmentCandidate(legacy).blockers.includes("training-review-binding"));
});

function combinedFixture(){
 const development=gateFixture(),trainingReport=development.comparison.trainingReport,p=holdoutPromptBatch();
 const rows=()=>holdoutCases().map(c=>({id:c.id,latencyMs:1,stopped:true,content:JSON.stringify({summary:"Fiktivní.",evidenceIds:c.handoff.evidence.map(e=>e.id)})}));
 const b=holdoutRuntimeBundles({fingerprint:p.fingerprint,base:rows(),adapter:rows()});
 const manifest={schema:HOLDOUT_RUNTIME_SCHEMA,syntheticOnly:true,identity:checkAdapterRuntimeTraining(trainingReport),suite:p.suite,fingerprint:p.fingerprint,runtime:{engine:"transformers-peft",device:"cpu",dtype:"float32",maxNewTokens:512,decoding:"greedy-unconstrained"},baseReportHash:b.base.summary.reportHash,adapterReportHash:b.adapter.summary.reportHash,baseValidResponses:10,adapterValidResponses:10,caseCount:10,semanticReview:"required",deployable:false,limitations:[]};
 for(const side of [b.base,b.adapter])for(const c of side.bundle.review.cases)c.verdict="pass";
 return {development,holdout:{trainingReport,manifest,base:b.base.bundle,adapter:b.adapter.bundle}};
}
test("combined readiness recomputes distinct screens and never permits deployment",()=>{
 const r=combinedFixture(),a=assessCombinedReadiness(r);
 assert.equal(a.syntheticScreensPassed,true);assert.equal(a.deployable,false);
 assert.equal(a.development.metrics.cases,40);assert.equal(a.holdout.metrics.cases,10);
 assert.equal(a.holdout.metrics.improved,0);assert.equal(a.productionBlockers.length,3);
 assert.deepEqual(assessCombinedReadiness(r),a);
 r.holdout.adapter.review.cases[0].verdict="critical-failure";r.holdout.adapter.review.cases[0].note="Fiktivní kritická chyba";
 const b=assessCombinedReadiness(r);
 assert.equal(b.syntheticScreensPassed,false);assert.ok(b.blockers.includes("holdout-critical"));assert.ok(b.blockers.includes("holdout-regressions"));
 r.holdout.adapter.review.cases[0].verdict="pending";
 const c=assessCombinedReadiness(r);assert.ok(c.blockers.includes("holdout-review"));assert.ok(c.blockers.includes("holdout-pass-rate"));
 r.holdout.adapter.review.cases[0].verdict="pass";
 r.development.comparison.base.review.cases[0].verdict="pass";
 assert.ok(assessCombinedReadiness(r).blockers.includes("development:improvements"));
});
test("combined readiness rejects other generations and caller-supplied summaries",()=>{
 const r=combinedFixture();
 const trainingReport={...r.holdout.trainingReport,adapterSha256:"f".repeat(64)};
 const holdout={...r.holdout,trainingReport,manifest:{...r.holdout.manifest,identity:checkAdapterRuntimeTraining(trainingReport)}};
 assert.throws(()=>assessCombinedReadiness({...r,holdout}),/Different model generations/);
 assert.throws(()=>assessCombinedReadiness({...r,syntheticScreensPassed:true}));
 assert.throws(()=>assessCombinedReadiness({...r,development:assessDevelopmentCandidate(r.development)}));
});

function centerFixture(){
 const gate=gateFixture(),trainingReview=gate.trainingReview;
 const variants=[["baseline",8,1,0.0001],["lower-learning-rate",8,1,0.00005],["higher-rank",16,1,0.0001],["second-epoch",8,2,0.0001]];
 const runs=variants.map(([id,rank,epochs,learningRate],i)=>{
   const comparison=structuredClone(gate.comparison),r=comparison.trainingReport;
   r.configuration={...r.configuration,rank,epochs,learningRate};
   r.epochs=Array.from({length:epochs},(_,j)=>({epoch:j+1,trainLoss:3.5,validationLoss:3.8-j*0.1}));
   r.trainableParameters=rank*16;r.adapterSha256=String(i+1).repeat(64);
   comparison.manifest.identity=checkAdapterRuntimeTraining(r);
   return {id,comparison};
 });
 return {trainingReview,runs};
}
test("sweep center recomputes four variants, preserves ties and rejects incomplete or inconsistent review",()=>{
 const r=centerFixture(),a=compareSweepCenter(r);
 assert.equal(a.deployable,false);assert.equal(a.holdoutUsed,false);assert.equal(a.selection,null);
 assert.deepEqual(a.recommendedCandidates,["baseline","lower-learning-rate"]);
 assert.equal(a.rows.length,4);assert.deepEqual(compareSweepCenter(r),a);
 r.runs[1].comparison.adapter.review.cases[2].verdict="pending";
 assert.ok(compareSweepCenter(r).blockers.includes("incomplete-review"));
 r.runs[1].comparison.adapter.review.cases[2].verdict="pass";
 r.runs[1].comparison.base.review.cases[2].verdict="fail";
 assert.ok(compareSweepCenter(r).blockers.includes("base-reference-inconsistent"));
});
test("sweep center rejects wrong variant, changed review, and inconsistent training configuration",()=>{
 const r=centerFixture();
 assert.throws(()=>compareSweepCenter({...r,runs:r.runs.slice(0,3)}));
 assert.throws(()=>compareSweepCenter({...r,runs:[r.runs[1],r.runs[0],...r.runs.slice(2)]}));
 const changed=structuredClone(r);changed.trainingReview.cases[0].note="Another review";
 assert.throws(()=>compareSweepCenter(changed));
 const bad=structuredClone(r);bad.runs[2].comparison.trainingReport.configuration.rank=8;
 bad.runs[2].comparison.manifest.identity=checkAdapterRuntimeTraining(bad.runs[2].comparison.trainingReport);
 assert.throws(()=>compareSweepCenter(bad));
});
