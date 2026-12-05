import test from "node:test";
import assert from "node:assert/strict";
import {inspectQuestionPeriod,inspectQuestionUnits,inspectQuestionParameters,compareRequestedPeriod} from "../lib/shared/ai-question-parameters.ts";
const ref="2026-12-05";
const range=(q,from,until,date=ref)=>{
 const p=inspectQuestionPeriod(q,date);
 assert.equal(p.status,"recognized",q);
 assert.deepEqual(p.range,{from,until},q);
 return p;
};
test("explicit calendar month, inclusive month range and year",()=>{
 range("Výdaje za říjen 2026?","2026-10","2026-11");
 range("Příjmy v prosinci 2026?","2026-12","2027-01");
 range("Výdaje za 2026-02?","2026-02","2026-03");
 range("Výdaje od 2025-11 do 2026-02?","2025-11","2026-03");
 range("Příjmy v roce 2025?","2025-01","2026-01");
});
test("relative periods use explicit reference including year boundaries",()=>{
 range("Příjmy za minulý měsíc?","2025-12","2026-01","2026-01-01");
 range("Výdaje tento měsíc?","2026-12","2027-01");
 range("Příjmy loni?","2025-01","2026-01");
 range("Výdaje letos?","2026-01","2027-01");
 range("Výdaje za posledních 3 uzavřených měsíců?","2026-09","2026-12");
 assert.throws(()=>inspectQuestionPeriod("Výdaje?","2026-02-29"));
 assert.throws(()=>inspectQuestionPeriod("Výdaje?",""));
});
test("unresolved, conflicting and unsupported periods abstain",()=>{
 for(const q of ["Výdaje za 2026-13?","Výdaje od 2026-04 do 2026-03?","Příjmy v říjnu?","Výdaje za poslední měsíc?","Výdaje dnes?","Výdaje za 2026-10-12?","Výdaje 2026-10 a 2026-11?","Výdaje za posledních 0 uzavřených měsíců?","Výdaje za posledních 121 uzavřených měsíců?","Ne za rok 2026.","Výdaje letos oproti loňsku?","Příjmy v roce 2026 kromě prosince."]){
   const p=inspectQuestionPeriod(q,ref);
   assert.equal(p.status,"clarify",q);
   assert.equal(p.range,null);
 }
 assert.equal(inspectQuestionPeriod("Jaká je hodnota portfolia?",ref).status,"unspecified");
});
test("explicit units retain differences and unsupported conversions",()=>{
 for(const [q,requested] of [
   ["Výsledek v Kč?",["CZK"]],["Výnos v procentech?",["percent"]],
   ["Kolik kusů?",["quantity"]],["Výsledek v Kč i %?",["CZK","percent"]]
 ]){
   assert.deepEqual(inspectQuestionUnits(q),{status:"recognized",requested});
 }
 assert.deepEqual(inspectQuestionUnits("Rozdíl v procentních bodech?"),{status:"clarify",requested:["percentage-points"]});
 assert.deepEqual(inspectQuestionUnits("Hodnota v EUR a USD?"),{status:"clarify",requested:["EUR","USD"]});
 assert.equal(inspectQuestionUnits("Hodnota v BTC?").status,"clarify");
 assert.equal(inspectQuestionUnits("Ne v Kč, jen v procentech.").status,"clarify");
 assert.equal(inspectQuestionUnits("Hodnota portfolia?").status,"unspecified");
});
test("exact interval comparison cannot widen or silently substitute evidence",()=>{
 const p=range("Výdaje za říjen 2026?","2026-10","2026-11");
 assert.equal(compareRequestedPeriod(p,{from:"2026-10",until:"2026-11"}),"exact-range");
 assert.equal(compareRequestedPeriod(p,{from:"2026-09",until:"2026-12"}),"different-range");
 assert.equal(compareRequestedPeriod(p,{from:"2026-10",until:"2026-12"}),"different-range");
 assert.equal(compareRequestedPeriod(p,null),"unknown-coverage");
 assert.throws(()=>compareRequestedPeriod(p,{from:"2026-10",until:"2026-10"}));
 const combined=inspectQuestionParameters("Výdaje za říjen 2026 v Kč?",ref);
 assert.equal(combined.executionAuthorized,false);
 assert.equal(combined.semanticVerified,false);
 assert.equal(combined.period.status,"recognized");
 assert.deepEqual(combined.units.requested,["CZK"]);
 assert.equal(compareRequestedPeriod(inspectQuestionPeriod("Dnes?",ref),null),"clarify");
});
