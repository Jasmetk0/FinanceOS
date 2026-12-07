import test from "node:test";
import assert from "node:assert/strict";
import {evaluationCases} from "../lib/shared/ai-evaluation-cases.ts";
import {runSyntheticEvaluation} from "../lib/server/ai-evaluation.ts";
import {prepareStudioBundle} from "../lib/server/ai-evaluation-studio.ts";
import {compareModelCandidates} from "../lib/server/ai-model-selection.ts";
async function fixture(model,digest,run,{fails=0,critical=false,technical=false,pending=false,variant="baseline"}={}){
 let i=0;const cases=evaluationCases();
 const report=await runSyntheticEvaluation(model,async()=>{
   const c=cases[i++];
   if(technical&&i===1)return new Response("bad",{status:503});
   return Response.json({model,done:true,done_reason:"stop",message:{role:"assistant",content:JSON.stringify({summary:"Fiktivní test "+run+".",evidenceIds:c.handoff.evidence.map(e=>e.id)})}});
 },undefined,variant);
 const {bundle}=prepareStudioBundle({action:"prepare",report,modelDigest:digest});
 for(let k=0;k<bundle.review.cases.length;k++){
   const c=bundle.review.cases[k];
   if(c.verdict==="technical-failure")continue;
   c.verdict=critical&&k===1?"critical-failure":pending&&k===2?"pending":k>=4&&k<4+fails?"fail":"pass";
 }
 return bundle;
}
const a="a".repeat(64),b="b".repeat(64);
async function batch(optsA={},optsB={}){
 return Promise.all([fixture("alpha:1",a,1,optsA),fixture("alpha:1",a,2,optsA),fixture("beta:1",b,1,optsB),fixture("beta:1",b,2,optsB)]);
}
test("equal repetitions with no critical/technical failures; compare worst run before aggregate",async()=>{
 const rows=await batch({fails:1},{fails:2});
 const result=compareModelCandidates(rows);
 assert.equal(result.outcome,"provisional-preference");
 assert.deepEqual(result.preferred,{model:"alpha:1",declaredDigest:a});
 assert.equal(result.results[0].worstPassRatePct,97.5);
 assert.equal(result.results[1].worstPassRatePct,95);
 assert.equal(result.results[0].topics.reduce((n,t)=>n+t.cases,0),80);
 assert.equal(result.results[0].topics.reduce((n,t)=>n+t.passed,0),78);
 assert.deepEqual(compareModelCandidates(rows.slice().reverse()).preferred,result.preferred);
});
test("hard safety gates, review pending, threshold and quality ties",async()=>{
 const rejected=compareModelCandidates(await batch({critical:true},{technical:true}));
 assert.equal(rejected.outcome,"no-eligible-candidate");assert.equal(rejected.preferred,null);
 assert.ok(rejected.results[0].reasons.includes("critical-financial-failure"));
 assert.ok(rejected.results[1].reasons.includes("technical-failure"));
 const pending=compareModelCandidates(await batch({pending:true}));
 assert.equal(pending.outcome,"review-incomplete");assert.equal(pending.preferred,null);
 assert.equal(pending.results[0].passRatePct,null);
 const threshold=compareModelCandidates(await batch({fails:5},{fails:4}));
 assert.deepEqual(threshold.preferred,{model:"beta:1",declaredDigest:b});
 assert.ok(threshold.results[0].reasons.includes("below-worst-run-threshold"));
 assert.equal(compareModelCandidates(await batch()).outcome,"quality-tie");
});
test("duplicate reports, aliases, changed digests, mixed prompts and unequal repeats reject",async()=>{
 const rows=await batch();
 for(const bad of [
   rows.slice(0,3),[rows[0],rows[0],rows[2],rows[3]],
   [{...rows[0],modelDigest:null},...rows.slice(1)],
   [{...rows[0],modelDigest:b},...rows.slice(1)],
   [rows[0],{...rows[1],modelDigest:"c".repeat(64)},rows[2],rows[3]],
   [rows[0],rows[1],rows[2],await fixture("beta:1",b,3,{variant:"evidence-first"})],
   [...rows,await fixture("alpha:1",a,3)]
 ])assert.throws(()=>compareModelCandidates(bad));
});
