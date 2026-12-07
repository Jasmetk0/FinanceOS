import test from "node:test";
import assert from "node:assert/strict";
import {adapterRuntimePrompts,adapterRuntimeBundles,checkAdapterRuntimeTraining,holdoutRuntimeBundles,HOLDOUT_RUNTIME_SCHEMA} from "../lib/server/ai-adapter-runtime.ts";
import {evaluationCases} from "../lib/shared/ai-evaluation-cases.ts";
import {approvedQuestionPrompt} from "../lib/server/local-model-probe.ts";
import {prepareStudioBundle} from "../lib/server/ai-evaluation-studio.ts";
import {holdoutCases} from "../lib/shared/ai-holdout-cases.ts";
import {holdoutPromptBatch} from "../lib/server/ai-holdout.ts";
const cases=evaluationCases(),manifest=adapterRuntimePrompts();
const rows=()=>cases.map(c=>({id:c.id,latencyMs:1,stopped:true,content:JSON.stringify({summary:"Fiktivní.",evidenceIds:c.handoff.evidence.map(e=>e.id)})}));
test("paired fixed prompts and canonical bundles, with no invented runtime digest",()=>{
 assert.equal(manifest.cases.length,40);
 assert.deepEqual(manifest.cases,cases.map(c=>({id:c.id,prompt:approvedQuestionPrompt(c.handoff).prompt})));
 const base=rows(),adapter=rows();
 adapter[0].stopped=false;adapter[1].content="not JSON";adapter[2].content=JSON.stringify({summary:"x",evidenceIds:[]});
 const result=adapterRuntimeBundles({fingerprint:manifest.fingerprint,base,adapter});
 assert.equal(result.base.summary.validResponses,40);
 assert.equal(result.adapter.summary.semantic.technical,3);
 assert.equal(result.adapter.summary.semantic.pending,37);
 for(const side of [result.base,result.adapter]){
   assert.equal(side.bundle.modelDigest,null);
   assert.deepEqual(prepareStudioBundle({action:"validate",bundle:side.bundle}),side);
 }
 for(const bad of [{fingerprint:"bad",base,adapter},{fingerprint:manifest.fingerprint,base:base.slice(1),adapter},{fingerprint:manifest.fingerprint,base:[base[1],...base.slice(1)],adapter}])assert.throws(()=>adapterRuntimeBundles(bad));
});
test("reject nontraining and unbound runtime inputs",()=>{
 for(const bad of [null,{}, {schema:"financeos-lora-smoke-result-v1"}, {adapterConfigSha256:"a".repeat(64)}])assert.throws(()=>checkAdapterRuntimeTraining(bad));
});

test("paired holdout runtime rejects cross-suite inputs and preserves pending versus technical failures",()=>{
 const h=holdoutPromptBatch(),makeRows=()=>holdoutCases().map(c=>({id:c.id,latencyMs:1,stopped:true,content:JSON.stringify({summary:"Fiktivní.",evidenceIds:c.handoff.evidence.map(e=>e.id)})}));
 const base=makeRows(),adapter=makeRows();adapter[0].stopped=false;adapter[1].content="invalid";
 const input={fingerprint:h.fingerprint,base,adapter};
 const out=holdoutRuntimeBundles(input);
 assert.equal(out.schema,HOLDOUT_RUNTIME_SCHEMA);
 assert.equal(out.base.summary.validResponses,10);assert.equal(out.adapter.summary.validResponses,8);
 assert.equal(out.adapter.bundle.report.results[0].summary,null);
 assert.equal(out.adapter.bundle.report.trainingEligible,false);
 assert.equal(out.adapter.bundle.review.cases.filter(c=>c.verdict==="technical-failure").length,2);
 assert.equal(out.adapter.bundle.review.cases.filter(c=>c.verdict==="pending").length,8);
 assert.equal(out.adapter.bundle.review.reportHash,out.adapter.summary.reportHash);
 assert.deepEqual(holdoutRuntimeBundles(input),out);
 assert.throws(()=>adapterRuntimeBundles(input));
 assert.throws(()=>holdoutRuntimeBundles({...input,fingerprint:manifest.fingerprint}));
 assert.throws(()=>holdoutRuntimeBundles({...input,adapter:adapter.slice(1)}));
 assert.throws(()=>holdoutRuntimeBundles({...input,base:[base[1],...base.slice(1)]}));
 assert.throws(()=>prepareStudioBundle({action:"validate",bundle:out.base.bundle}));
});
