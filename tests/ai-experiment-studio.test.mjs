import test from "node:test";
import assert from "node:assert/strict";
import {evaluationCases} from "../lib/shared/ai-evaluation-cases.ts";
import {runSyntheticEvaluation} from "../lib/server/ai-evaluation.ts";
import {prepareStudioBundle} from "../lib/server/ai-evaluation-studio.ts";
import {compareExperimentStudio} from "../lib/server/ai-experiment-studio.ts";
async function fixture(model,digest,run){
 let i=0;const cases=evaluationCases();
 const report=await runSyntheticEvaluation(model,async()=>{
   const c=cases[i++];
   return Response.json({model,done:true,done_reason:"stop",message:{role:"assistant",content:JSON.stringify({summary:"Fiktivní "+run+".",evidenceIds:c.handoff.evidence.map(e=>e.id)})}});
 });
 return prepareStudioBundle({action:"prepare",report,modelDigest:digest}).bundle;
}
const fixtures=()=>Promise.all([fixture("alpha:1","a".repeat(64),1),fixture("alpha:1","a".repeat(64),2),fixture("beta:1","b".repeat(64),1),fixture("beta:1","b".repeat(64),2)]);
test("studio uses identical selection gates, with no preferred model before complete review",async()=>{
 const bundles=await fixtures();
 const pending=compareExperimentStudio({bundles});
 assert.equal(pending.outcome,"review-incomplete");assert.equal(pending.preferred,null);
 for(const b of bundles)for(const c of b.review.cases)c.verdict="pass";
 bundles[2].review.cases[0].verdict="critical-failure";
 const reviewed=compareExperimentStudio({bundles});
 assert.equal(reviewed.outcome,"provisional-preference");
 assert.equal(reviewed.preferred.model,"alpha:1");
 assert.equal(reviewed.results[1].critical,1);
});
test("reject malformed batch, oversized individual input, duplicate reports and tampered review",async()=>{
 const bundles=await fixtures();
 for(const raw of [null,[],{bundles:[]},{bundles,extra:true},{bundles:[bundles[0],bundles[0],...bundles.slice(2)]},{bundles:[{...bundles[0],extra:"x".repeat(512*1024)},...bundles.slice(1)]},{bundles:[{...bundles[0],review:{...bundles[0].review,reportHash:"bad"}},...bundles.slice(1)]}])assert.throws(()=>compareExperimentStudio(raw));
});
