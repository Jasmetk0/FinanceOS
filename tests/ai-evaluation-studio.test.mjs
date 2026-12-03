import test from "node:test";
import assert from "node:assert/strict";
import {evaluationCases} from "../lib/shared/ai-evaluation-cases.ts";
import {runSyntheticEvaluation} from "../lib/server/ai-evaluation.ts";
import {prepareStudioBundle,STUDIO_SCHEMA} from "../lib/server/ai-evaluation-studio.ts";
const digest="a".repeat(64);
async function fixture(){
 let i=0;const cases=evaluationCases();
 return runSyntheticEvaluation("local:1",async()=>{
   const c=cases[i++];
   if(i===1)return new Response("bad",{status:503});
   return Response.json({model:"local:1",done:true,done_reason:"stop",message:{role:"assistant",content:JSON.stringify({summary:"Fiktivní.",evidenceIds:c.handoff.evidence.map(e=>e.id)})}});
 },undefined,"evidence-first");
}
test("studio creates a portable review bound to the exact complete report",async()=>{
 const report=await fixture();
 const prepared=prepareStudioBundle({action:"prepare",report,modelDigest:digest});
 assert.equal(prepared.bundle.schema,STUDIO_SCHEMA);
 assert.equal(prepared.bundle.modelDigest,digest);
 assert.equal(prepared.summary.semantic.pending,23);
 assert.equal(prepared.summary.semantic.technical,1);
 assert.equal(prepared.summary.semantic.passRatePct,null);
 const roundtrip=prepareStudioBundle({action:"validate",bundle:JSON.parse(JSON.stringify(prepared.bundle))});
 assert.deepEqual(roundtrip,prepared);
});
test("manual decisions survive export/import but technical failures cannot be overridden",async()=>{
 const report=await fixture(),{bundle}=prepareStudioBundle({action:"prepare",report,modelDigest:null});
 bundle.review.cases[1].verdict="critical-failure";
 for(const c of bundle.review.cases.slice(2))c.verdict="pass";
 const restored=prepareStudioBundle({action:"validate",bundle});
 assert.equal(restored.summary.semantic.critical,1);
 assert.equal(restored.summary.semantic.passed,22);
 assert.equal(restored.summary.semantic.passRatePct,100*22/24);
 bundle.review.cases[0].verdict="pass";
 assert.throws(()=>prepareStudioBundle({action:"validate",bundle}));
});
test("incompatible suites, missing decisions, mismatched hashes and extra fields rejected",async()=>{
 const report=await fixture(),{bundle}=prepareStudioBundle({action:"prepare",report,modelDigest:digest});
 for(const bad of [
 {...bundle,schema:"old"},{...bundle,extra:true},{...bundle,modelDigest:"bad"},
 {...bundle,report:{...report,fingerprint:"bad"}},
 {...bundle,review:{...bundle.review,reportHash:"bad"}},
 {...bundle,review:{...bundle.review,cases:bundle.review.cases.slice(1)}},
 {...bundle,review:undefined}
 ])assert.throws(()=>prepareStudioBundle({action:"validate",bundle:bad}));
 assert.throws(()=>prepareStudioBundle({action:"prepare",report,modelDigest:digest,extra:true}));
});
