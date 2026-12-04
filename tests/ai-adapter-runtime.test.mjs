import test from "node:test";
import assert from "node:assert/strict";
import {adapterRuntimePrompts,adapterRuntimeBundles,checkAdapterRuntimeTraining} from "../lib/server/ai-adapter-runtime.ts";
import {evaluationCases} from "../lib/shared/ai-evaluation-cases.ts";
import {approvedQuestionPrompt} from "../lib/server/local-model-probe.ts";
import {prepareStudioBundle} from "../lib/server/ai-evaluation-studio.ts";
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
