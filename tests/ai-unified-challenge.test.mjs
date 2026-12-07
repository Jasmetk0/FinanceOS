import test from "node:test";
import assert from "node:assert/strict";
import {unifiedChallengeCases} from "../scripts/build-ai-unified-challenge.mjs";
import {runUnifiedChallenge} from "../scripts/benchmark-ai-unified-challenge.mjs";
import {runUnifiedCase} from "../scripts/benchmark-ai-unified.mjs";
test("challenge inventory includes fresh financial evidence and all eleven derived operation IDs",()=>{
 const cases=unifiedChallengeCases();
 assert.equal(cases.length,40);
 assert.equal(new Set(cases.map(c=>c.id)).size,40);
 assert.equal(cases.filter(c=>c.kind==="canonical").length,8);
 assert.equal(cases.filter(c=>c.kind==="paraphrase").length,11);
 assert.equal(new Set(cases.filter(c=>c.kind==="paraphrase").flatMap(c=>c.expected.ids)).size,11);
 assert.equal(cases.filter(c=>c.kind==="withhold").length,14);
 assert.equal(cases.filter(c=>c.kind==="evidence").length,4);
 assert.equal(cases.filter(c=>c.kind==="confirmation").length,3);
 assert.ok(cases.every(c=>!Object.hasOwn(c,"route")&&Object.keys(c.reports).length===4));
 assert.deepEqual(cases,unifiedChallengeCases());
});
test("challenge preserves all diagnostic outcomes and is deterministic",()=>{
 const r=runUnifiedChallenge();
 assert.deepEqual(r,runUnifiedChallenge());
 assert.match(r.fixtureSha256,/^[a-f0-9]{64}$/);
 assert.equal(r.total.count,40);
 assert.equal(r.observations.length,40);
 assert.equal(r.total.passed,r.observations.filter(o=>o.passed).length);
 assert.equal(r.total.critical,r.observations.filter(o=>o.critical).length);
 assert.equal(Object.values(r.byKind).reduce((sum,g)=>sum+g.count,0),40);
 assert.equal(r.trainingEligible,false);
 assert.equal(r.independentReview,false);
 assert.equal(r.deployable,false);
});
test("changed numeric evidence produces a known result and no-route context guards remain active",()=>{
 const cases=unifiedChallengeCases();
 for(const id of ["XC02","XE01","XE02","XE03","XE04","XF01","XF02","XF03"]){
  const c=cases.find(c=>c.id===id);
  const r=runUnifiedCase(c);
  assert.equal(r.passed,true,JSON.stringify(r));
 }
});
test("all 213 earlier benchmark cases are strict unchanged regressions",()=>{
 const r=runUnifiedChallenge();
 assert.equal(r.prior.unifiedFixtureSha256,"f672472c04ca6eec9b9e473eae39df49f3e17f1493fea5f304538fd20b12cd82");
 assert.equal(r.prior.stressFixtureSha256,"211371996bfcbfd46f59f0fe28b66ada7b77aaa4e8346c5157a2b877506f6101");
 assert.equal(r.prior.original.passed,68);
 assert.equal(r.prior.challenge.passed,40);
 assert.equal(r.prior.stress.passed,48);
 assert.equal(r.prior.unified.passed,57);
 assert.equal(r.prior.original.critical+r.prior.challenge.critical+r.prior.stress.critical+r.prior.unified.critical,0);
});
