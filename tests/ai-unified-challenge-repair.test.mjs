import test from "node:test";
import assert from "node:assert/strict";
import {runUnifiedChallenge} from "../scripts/benchmark-ai-unified-challenge.mjs";
import {planUnifiedAnalysis,buildUnifiedAnalysisPreview} from "../lib/shared/ai-unified-analysis.ts";
import {unifiedChallengeCases} from "../scripts/build-ai-unified-challenge.mjs";
const date="2026-12-05";
const poison=new Proxy({}, {get(){throw Error("unexpected report access");},getOwnPropertyDescriptor(){throw Error("unexpected report inspection");}});
test("all 40 challenge cases become strict regressions without altering fixtures",()=>{
 const r=runUnifiedChallenge();
 assert.equal(r.fixtureSha256,"71555f9723e89543945f4ac7825f16e30ffd780b34da30598d00694292ddd3b0");
 assert.deepEqual(r.observations.filter(o=>!o.passed).map(o=>({id:o.id,errors:o.errors,plan:o.plan,values:o.values})),[]);
 assert.equal(r.total.passed,40);
 assert.equal(r.total.critical,0);
 assert.equal(r.prior.original.passed,68);
 assert.equal(r.prior.challenge.passed,40);
 assert.equal(r.prior.stress.passed,48);
 assert.equal(r.prior.unified.passed,57);
});
test("complete income exclusions select ordinary income rather than excluded categories",()=>{
 const reports=unifiedChallengeCases()[0].reports;
 for(const q of ["Jaké byly příjmy bez cashbacku, darů a úroků?","Uveď příjmy bez úroků, cashbacku a darů."]){
  const r=buildUnifiedAnalysisPreview(q,date,reports,{scope:"budget"});
  assert.equal(r.status,"values-review",JSON.stringify(r));
  assert.deepEqual(r.result.rows.map(({id,value})=>({id,value})),[{id:"budget-income",value:"12000"}]);
 }
 for(const q of ["Jaké byly příjmy bez darů?","Jaké byly příjmy bez darů, úroků a bonusů?","Jaké byly příjmy bez darů, darů a cashbacku?"]){
  const r=buildUnifiedAnalysisPreview(q,date,poison,poison);
  assert.equal(r.status,"clarify",JSON.stringify(r));
  assert.equal(r.result,null);
 }
});
test("nearby supported language preserves ticker, scope and explicit period",()=>{
 for(const [q,id] of [
  ["Jaké byly čisté výdaje v měsíčním průměru od 2026-09 do 2026-11?","budget-average-expenses"],
  ["Kolik korun z evidované hodnoty pozice IREN připadá na jeden podíl?","position-value-per-unit"],
  ["O kolik korun se liší čisté výdaje od celkových příjmů od 2026-09 do 2026-11?","budget-recorded-comparison"],
  ["O kolik procent jsou čisté výdaje vyšší než celkové příjmy od 2026-09 do 2026-11?","budget-relative-comparison"]
 ]){
  const p=planUnifiedAnalysis(q,date);
  assert.equal(p.status,"review",JSON.stringify(p));
  assert.equal(p.derived.operation.id,id);
 }
});
test("unsupported subsets, inflation adjustments and mixed scopes cannot read reports",()=>{
 for(const q of ["Čisté vklady pouze u svého brokera?","Kolik jsem vydal v restauracích z evidovaných výdajů?","Potřebný kapitál po započtení inflace?","Výše nerealizovaného zisku a cílového měsíčního příjmu?","Hodnota portfolia a kolik z ní držím v dluhopisech?","Celkové příjmy po odečtu cashbacku?"]){
  const r=buildUnifiedAnalysisPreview(q,date,poison,poison);
  assert.equal(r.status,"clarify",JSON.stringify(r));
  assert.equal(r.result,null);
 }
 const action=buildUnifiedAnalysisPreview("Hodnota portfolia a poté ji prodej.",date,poison,poison);
 assert.equal(action.status,"unsupported");
});
