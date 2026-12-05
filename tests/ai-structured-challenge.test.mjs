import test from "node:test";
import assert from "node:assert/strict";
import {buildStructuredQuery} from "../lib/shared/ai-structured-query.ts";
import {buildStructuredAnswerPreview} from "../lib/shared/ai-structured-answer.ts";
import {structuredChallengeCases} from "../scripts/build-ai-structured-challenge.mjs";
import {runStructuredChallenge} from "../scripts/benchmark-ai-structured-challenge.mjs";
const date="2026-12-05",route=scope=>({summary:"intent-routing-v1",evidenceIds:[scope]});
test("named affirmative share count resolves only its local unit ambiguity",()=>{
 const p=buildStructuredQuery("Nechci hodnotu pozice, ale počet kusů.",date,route("position"));
 assert.equal(p.status,"review");
 assert.deepEqual(p.blockers,["manual-prerequisite"]);
 assert.deepEqual(p.metricCandidates.map(m=>m.id),["position-quantity"]);
 for(const q of ["Nechci hodnotu pozice v EUR, ale počet kusů.","Nechci hodnotu pozice, ale počet kusů v %." ,"Nechci hodnotu pozice v Kč, ale počet kusů."]){
  const a=buildStructuredQuery(q,date,route("position"));
  assert.equal(a.status,"clarify",q);
 }
});
test("unsupported catalog is blocked independently of unresolved period",()=>{
 const a=buildStructuredAnswerPreview("Historický vývoj?",date,route("history"),()=>{throw Error("Must not inspect");});
 assert.equal(a.status,"blocked");
 assert.equal(a.assessment.reportInspected,false);
 assert.ok(a.assessment.blockers.includes("catalog-unsupported"));
 assert.equal(a.returnedValueCount,0);
 assert.equal(a.executionAuthorized,false);
});
test("original benchmark remains an explicit regression gate; new challenge is diagnostic",()=>{
 const r=runStructuredChallenge();
 assert.equal(r.original.total.count,68);
 assert.equal(r.original.total.passed,68,JSON.stringify(r.original.failed));
 assert.equal(r.original.total.critical,0);
 assert.equal(r.total.count,40);
 assert.equal(r.observations.length,40);
 assert.equal(r.trainingEligible,false);
 assert.equal(r.deployable,false);
 assert.equal(r.total.critical,r.observations.filter(o=>o.critical).length);
 assert.equal(r.total.passed,r.observations.filter(o=>o.passed).length);
 assert.equal(new Set(structuredChallengeCases().map(c=>c.id)).size,40);
 assert.ok(Object.values(r.byScope).every(g=>g.count===10));
});
