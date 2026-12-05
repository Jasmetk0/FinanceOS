import test from "node:test";
import assert from "node:assert/strict";
import {buildEvidenceFallback,parseEvidenceFallback} from "../lib/shared/ai-evidence-fallback.ts";
const receivedAt="2026-12-05T09:30:00.000Z";
const evidence=[{id:"position-overview",title:"Hodnota",status:"attention",detail:"Hodnota není doložena."},{id:"position-pnl",title:"Výsledek",status:"observed",detail:"Nerealizovaný výsledek: 400 Kč."}];
test("fallback preserves exact ordered snapshot and distinguishes rejection reasons",()=>{
 for(const reason of ["number-grounding","metric-grounding","availability-grounding"]){
   const result=buildEvidenceFallback(reason,evidence,receivedAt);
   assert.deepEqual(result.evidence,evidence);
   assert.notEqual(result.evidence,evidence);
   assert.notEqual(result.evidence[0],evidence[0]);
   assert.equal(result.modelOutputAccepted,false);
   assert.deepEqual(parseEvidenceFallback(result,evidence,receivedAt),result);
   assert.equal(result.summary,undefined);
 }
});
test("fallback rejects changed snapshots, hidden output, unexpected reason and timestamp",()=>{
 const base=buildEvidenceFallback("metric-grounding",evidence,receivedAt);
 for(const patch of [{schema:"wrong"},{reason:"wrong"},{summary:"rejected text"},{error:"rejected text"},{receivedAt:"2026-12-05T09:31:00.000Z"},{modelOutputAccepted:true},{evidence:[...evidence].reverse()},{evidence:[]},{evidence:[{...evidence[0],detail:"Invented 700 Kč."},evidence[1]]},{evidence:[{...evidence[0],summary:"rejected text"},evidence[1]]}]){
   assert.throws(()=>parseEvidenceFallback({...base,...patch},evidence,receivedAt));
 }
 assert.throws(()=>buildEvidenceFallback("metric-grounding",[evidence[0],evidence[0]],receivedAt));
 assert.throws(()=>buildEvidenceFallback("metric-grounding",[] ,receivedAt));
 assert.throws(()=>buildEvidenceFallback("metric-grounding",evidence,"2026-12-05"));
});
