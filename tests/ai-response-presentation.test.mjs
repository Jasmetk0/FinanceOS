import test from "node:test";
import assert from "node:assert/strict";
import {presentEvidence} from "../lib/shared/ai-response-presentation.ts";
import {evaluationCases} from "../lib/shared/ai-evaluation-cases.ts";
import {localEvidenceSource} from "../lib/shared/local-analysis.ts";
test("all benchmark source findings have fixed navigation and status counts, not confidence scores",()=>{
 for(const c of evaluationCases()){
   const evidence=c.handoff.evidence,p=presentEvidence(evidence);
   assert.equal(p.rows.length,evidence.length);
   for(const status of ["observed","attention","unavailable"])assert.equal(p.counts[status],evidence.filter(e=>e.status===status).length);
   for(const row of p.rows){
     assert.ok(row.source.href.startsWith("/"));
     assert.deepEqual(row.finding,evidence[row.index-1]);
     assert.equal(row.nextStep===null,row.finding.status==="observed");
   }
 }
});
test("source classification distinguishes recorded data, declared goals and hypothetical calculations",()=>{
 const cases=evaluationCases();
 for(const [id,kind] of [["position-known","recorded"],["goal-capital","declared"],["goal-opt-shortfall","calculated"],["simulation-real","calculated"]])
   assert.ok(presentEvidence(cases.find(c=>c.id===id).handoff.evidence).rows.every(r=>r.kind===kind));
 const unavailable=presentEvidence(cases.find(c=>c.id==="goal-opt-missing").handoff.evidence);
 assert.equal(unavailable.counts.unavailable,2);
 assert.ok(unavailable.rows.every(r=>r.statusLabel==="Nedoloženo"));
});
test("untrusted IDs and finding prose never supply navigation",()=>{
 for(const id of ["constructor","__proto__","https://example.invalid","unknown"]){
   assert.equal(localEvidenceSource(id),null);
   const p=presentEvidence([{id,title:"https://example.invalid",detail:"javascript:alert(1)",status:"attention"}]);
   assert.equal(p.rows[0].source,null);assert.equal(p.rows[0].nextStep,null);
 }
});
