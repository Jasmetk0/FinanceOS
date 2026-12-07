import test from "node:test";
import assert from "node:assert/strict";
import {benchmarkManifest} from "../lib/server/ai-benchmark-case.ts";
import {evaluationCases} from "../lib/shared/ai-evaluation-cases.ts";
import {runSyntheticEvaluation} from "../lib/server/ai-evaluation.ts";
import {prepareStudioBundle} from "../lib/server/ai-evaluation-studio.ts";
import {reviewQueue,reviewProgress,recurringReviewIssues,reviewHandoff} from "../lib/shared/ai-review-intelligence.ts";
const manifest=benchmarkManifest(),cases=evaluationCases(),digest="a".repeat(64);
async function fixture(tag,variant="baseline",modelDigest=digest){
 let i=0;
 const report=await runSyntheticEvaluation("local:1",async()=>{
   const c=cases[i++];
   if(i===2)return new Response("bad",{status:503});
   return Response.json({model:"local:1",done:true,done_reason:"stop",message:{role:"assistant",content:JSON.stringify({summary:"Fiktivní "+tag+".",evidenceIds:c.handoff.evidence.map(e=>e.id)})}});
 },undefined,variant);
 return prepareStudioBundle({action:"prepare",report,modelDigest}).bundle;
}
test("queue keeps original indices, combines filters, and never auto-judges markers",async()=>{
 const b=await fixture("A");b.review.cases[0].verdict="critical-failure";b.review.cases[2].verdict="fail";
 const before=JSON.stringify(b);
 assert.equal(reviewQueue(b,"all","all",false).length,40);
 assert.equal(reviewQueue(b,"pending","all",false).length,37);
 assert.deepEqual(reviewQueue(b,"critical-failure","all",false).map(r=>r.index),[0]);
 assert.deepEqual(reviewQueue(b,"technical-failure","all",false).map(r=>r.index),[1]);
 assert.ok(reviewQueue(b,"missing-markers","all",false).every(r=>r.index!==1&&r.missingMarkers>0));
 assert.ok(reviewQueue(b,"all","risk",false).every(r=>r.case.topic==="risk"));
 assert.deepEqual(reviewQueue(b,"all","all",true).slice(0,3).map(r=>r.index),[0,1,2]);
 assert.deepEqual(reviewProgress(b),{total:40,pending:37,technical:1,manuallyReviewed:2});
 assert.equal(JSON.stringify(b),before);
});
test("recurrence only same known digest, model, prompt and distinct report hashes",async()=>{
 const a=await fixture("A"),b=await fixture("B"),other=await fixture("C","evidence-first"),changed=await fixture("D","baseline","b".repeat(64));
 a.review.cases[0].verdict="critical-failure";b.review.cases[0].verdict="fail";
 const result=recurringReviewIssues([a,b,a,other,changed],a);
 assert.equal(result.runs,2);
 assert.equal(result.cases.length,2);
 assert.equal(result.cases[0].critical,1);assert.equal(result.cases[0].failed,1);
 assert.equal(result.cases[1].technical,2);
 assert.equal(recurringReviewIssues([a,b],{...a,modelDigest:null}).runs,0);
});
test("review context is exact current synthetic case, never arbitrary imported evidence",async()=>{
 const b=await fixture("A");
 assert.deepEqual(reviewHandoff(b,manifest,0),cases[0].handoff);
 assert.equal(reviewHandoff(b,{...manifest,fingerprint:"bad"},0),null);
 assert.equal(reviewHandoff(b,manifest,-1),null);
 assert.equal(reviewHandoff({...b,report:{...b.report,results:[b.report.results[1],...b.report.results.slice(1)]}},manifest,0),null);
});
