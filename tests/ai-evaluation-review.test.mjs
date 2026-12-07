import test from "node:test";
import assert from "node:assert/strict";
import {evaluationCases} from "../lib/shared/ai-evaluation-cases.ts";
import {runSyntheticEvaluation} from "../lib/server/ai-evaluation.ts";
import {createReviewTemplate,summarizeEvaluation,validateEvaluationReport} from "../lib/server/ai-evaluation-review.ts";
async function fixture(){
 let i=0;const cases=evaluationCases();
 return runSyntheticEvaluation("local:1",async()=>{
   const c=cases[i++];
   if(i===1)return new Response("bad",{status:503});
   return Response.json({model:"local:1",done:true,done_reason:"stop",message:{role:"assistant",content:JSON.stringify({summary:c.markers.map(m=>m.value+(m.unit==="CZK"?" Kč":" %")).join("; ")||"Fiktivní.",evidenceIds:c.handoff.evidence.map(e=>e.id)})}});
 });
}
test("expanded benchmark contains 40 unique cases and signed expected amounts",()=>{
 const cases=evaluationCases();assert.equal(cases.length,40);
 assert.deepEqual(cases.find(c=>c.id==="portfolio-loss").markers.map(m=>m.value),[-210,-20]);
 assert.deepEqual(cases.find(c=>c.id==="simulation-inflation").markers.map(m=>m.value),[121000,100000]);
});
test("report validation rejects different suite, modified counts, case omissions and forged markers",async()=>{
 const report=await fixture();assert.deepEqual(validateEvaluationReport(report),report);
 for(const patch of [{suite:"financeos-synthetic-eval-v2"},{fingerprint:"bad"},{validResponses:40},{results:report.results.slice(1)},{numericMarkers:{present:0,total:0}}])assert.throws(()=>validateEvaluationReport({...report,...patch}));
 const copy=structuredClone(report);copy.results[1].rubric=["changed"];assert.throws(()=>validateEvaluationReport(copy));
});
test("review is report-bound; pending is not a score and technical failure cannot be overridden",async()=>{
 const report=await fixture(),review=createReviewTemplate(report);
 assert.equal(summarizeEvaluation(report).semantic.passRatePct,null);
 assert.equal(review.cases[0].verdict,"technical-failure");
 const done={...review,cases:review.cases.map((c,i)=>({...c,verdict:i===0?"technical-failure":i===1?"critical-failure":"pass"}))};
 const summary=summarizeEvaluation(report,done);
 assert.deepEqual(summary.semantic,{passed:38,failed:0,critical:1,technical:1,pending:0,passRatePct:100*38/40});
 assert.throws(()=>summarizeEvaluation(report,{...done,reportHash:"bad"}));
 done.cases[0].verdict="pass";assert.throws(()=>summarizeEvaluation(report,done));
});
