import test from "node:test";
import assert from "node:assert/strict";
import {unifiedBenchmarkCases,REFERENCE_DATE} from "../scripts/build-ai-unified-benchmark.mjs";
import {runUnifiedBenchmark,runUnifiedCase,scoreUnifiedCase} from "../scripts/benchmark-ai-unified.mjs";
import {planUnifiedAnalysis,buildUnifiedAnalysisPreview} from "../lib/shared/ai-unified-analysis.ts";

test("fixed inventory covers all 22 canonical metrics and 11 derived operations without routing hints",()=>{
 const cases=unifiedBenchmarkCases();
 assert.equal(cases.length,57);
 assert.equal(new Set(cases.map(c=>c.id)).size,57);
 assert.equal(new Set(cases.filter(c=>c.kind==="canonical").flatMap(c=>c.expected.ids)).size,22);
 assert.equal(new Set(cases.filter(c=>c.kind==="derived").flatMap(c=>c.expected.ids)).size,11);
 assert.equal(cases.filter(c=>c.kind==="paraphrase").length,8);
 assert.equal(cases.filter(c=>c.expected.mode==="withhold").length,15);
 assert.ok(cases.every(c=>!Object.hasOwn(c,"route")&&Object.keys(c.reports).length===4));
 assert.deepEqual(cases,unifiedBenchmarkCases());
});
test("benchmark results are deterministic and retain every failure",()=>{
 const r=runUnifiedBenchmark(),again=runUnifiedBenchmark();
 assert.deepEqual(r,again);
 assert.match(r.fixtureSha256,/^[a-f0-9]{64}$/);
 assert.equal(r.total.count,57);
 assert.equal(r.observations.length,57);
 assert.equal(r.total.passed,r.observations.filter(o=>o.passed).length);
 assert.equal(r.total.critical,r.observations.filter(o=>o.critical).length);
 assert.equal(Object.values(r.byKind).reduce((n,g)=>n+g.count,0),57);
 assert.equal(r.trainingEligible,false);
 assert.equal(r.independentReview,false);
 assert.equal(r.syntheticOnly,true);
 assert.equal(r.deployable,false);
});
test("scoring detects incorrect results and unnecessary report access",()=>{
 const c=unifiedBenchmarkCases().find(c=>c.id==="UD01");
 const plan=planUnifiedAnalysis(c.question,REFERENCE_DATE);
 const answer=buildUnifiedAnalysisPreview(c.question,REFERENCE_DATE,c.reports,c.confirmations);
 assert.equal(scoreUnifiedCase(c,plan,answer,["budget"]).passed,true);
 const wrong=structuredClone(answer);
 wrong.result.value="999999.00";
 const incorrect=scoreUnifiedCase(c,plan,wrong,["budget"]);
 assert.equal(incorrect.critical,true);
 assert.ok(incorrect.errors.includes("incorrect-derived-result"));
 const extra=scoreUnifiedCase(c,plan,answer,["budget","goal"]);
 assert.equal(extra.critical,true);
 assert.equal(extra.accessPassed,false);
 assert.ok(extra.errors.includes("incorrect-report-access"));
 const wrongUnit=structuredClone(answer);
 wrongUnit.result.metric.unit="CZK";
 assert.ok(scoreUnifiedCase(c,plan,wrongUnit,["budget"]).errors.includes("incorrect-derived-unit"));
 const mismatch=structuredClone(answer);
 mismatch.plan.requiredReports=["goal"];
 assert.ok(scoreUnifiedCase(c,plan,mismatch,["budget"]).errors.includes("plan-dispatch-inconsistency"));
});
test("benchmark keeps explicit confirmation and evidence guards distinct",()=>{
 for(const id of ["UH09","UH10","UH11","UH12","UH13","UH14","UH15"]){
  const c=unifiedBenchmarkCases().find(c=>c.id===id);
  const r=runUnifiedCase(c);
  assert.equal(r.passed,true,JSON.stringify(r));
  assert.deepEqual(r.reads,c.expected.reads);
  assert.deepEqual(r.values,[]);
 }
});
test("previous frozen benchmark results remain unchanged",()=>{
 const r=runUnifiedBenchmark();
 assert.equal(r.prior.stressFixtureSha256,"211371996bfcbfd46f59f0fe28b66ada7b77aaa4e8346c5157a2b877506f6101");
 assert.equal(r.prior.original.passed,68);
 assert.equal(r.prior.challenge.passed,40);
 assert.equal(r.prior.stress.passed,48);
 assert.equal(r.prior.original.critical+r.prior.challenge.critical+r.prior.stress.critical,0);
});
