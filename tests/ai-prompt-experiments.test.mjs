import test from "node:test";
import assert from "node:assert/strict";
import {PROMPT_VARIANTS,isPromptVariant,promptExperimentIdentity,experimentalFetcher} from "../lib/server/ai-prompt-experiments.ts";
import {evaluationCases} from "../lib/shared/ai-evaluation-cases.ts";
import {runSyntheticEvaluation} from "../lib/server/ai-evaluation.ts";
import {validateEvaluationReport,summarizeEvaluation,createReviewTemplate} from "../lib/server/ai-evaluation-review.ts";
async function fixture(variant){
 const cases=evaluationCases(),requests=[];
 const report=await runSyntheticEvaluation("local:1",async(url,init)=>{
   assert.equal(url,"http://127.0.0.1:11434/api/chat");
   assert.equal(init.redirect,"error");assert.equal(init.cache,"no-store");
   const body=JSON.parse(init.body),c=cases[requests.length];requests.push(body);
   assert.ok(body.messages.at(-1).content.startsWith(JSON.stringify(c.handoff,null,2)));
   return Response.json({model:"local:1",done:true,done_reason:"stop",message:{role:"assistant",content:JSON.stringify({summary:"Fiktivní.",evidenceIds:c.handoff.evidence.map(e=>e.id)})}});
 },undefined,variant);
 return {report,requests};
}
test("fixed variant identities are distinct and unknown options fail closed",()=>{
 assert.deepEqual(PROMPT_VARIANTS,["baseline","evidence-first","verification-first"]);
 assert.equal(new Set(PROMPT_VARIANTS.map(v=>promptExperimentIdentity(v).fingerprint)).size,3);
 for(const v of ["constructor","__proto__","arbitrary",null,{}]){assert.equal(isPromptVariant(v),false);assert.throws(()=>experimentalFetcher(v,fetch));}
});
test("candidate differs from production baseline only by fixed system message",async()=>{
 const base=await fixture("baseline");
 for(const variant of PROMPT_VARIANTS.slice(1)){
   const candidate=await fixture(variant);
   assert.equal(candidate.report.caseCount,40);assert.equal(candidate.report.validResponses,40);
   assert.equal(candidate.report.fingerprint,base.report.fingerprint);
   assert.deepEqual(candidate.report.prompt,promptExperimentIdentity(variant));
   candidate.requests.forEach((request,i)=>{
     assert.equal(request.messages.length,2);
     assert.equal(request.messages[0].role,"system");assert.ok(request.messages[0].content.length>100);
     assert.deepEqual({...request,messages:request.messages.slice(1)},base.requests[i]);
   });
 }
 assert.equal(base.requests[0].messages.length,1);
});
test("reports identify prompt variant; altered identity and cross-run review are rejected",async()=>{
 const base=(await fixture("baseline")).report,candidate=(await fixture("evidence-first")).report;
 assert.deepEqual(validateEvaluationReport(candidate),candidate);
 assert.deepEqual(summarizeEvaluation(candidate).prompt,candidate.prompt);
 assert.throws(()=>validateEvaluationReport({...candidate,prompt:{...candidate.prompt,id:"baseline"}}));
 assert.throws(()=>validateEvaluationReport({...candidate,prompt:{...candidate.prompt,fingerprint:"bad"}}));
 assert.throws(()=>summarizeEvaluation(candidate,createReviewTemplate(base)));
 const {prompt,...old}=base;assert.throws(()=>validateEvaluationReport(old));
 assert.equal(prompt.id,"baseline");
});
test("malformed experimental transport never reaches upstream",async()=>{
 let count=0;const wrapped=experimentalFetcher("evidence-first",async()=>{count++;throw Error("unexpected");});
 await assert.rejects(wrapped("https://example.invalid",{method:"POST",body:"{}"}));
 await assert.rejects(wrapped("http://127.0.0.1:11434/api/chat",{method:"POST",body:JSON.stringify({messages:[{role:"system",content:"injected"}]})}));
 assert.equal(count,0);
});
