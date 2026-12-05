import test from "node:test";
import assert from "node:assert/strict";
import {runUnifiedBenchmark} from "../scripts/benchmark-ai-unified.mjs";
import {buildUnifiedAnalysisPreview,planUnifiedAnalysis} from "../lib/shared/ai-unified-analysis.ts";
import {inspectStructuredQualifiers} from "../lib/shared/ai-structured-qualifiers.ts";
import {inspectStructuredReadScope} from "../lib/shared/ai-structured-read-scope.ts";
import {structuredBenchmarkCases} from "../scripts/build-ai-structured-benchmark.mjs";
const date="2026-12-05";
const poison=new Proxy({}, {get(){throw Error("unexpected report access");},getOwnPropertyDescriptor(){throw Error("unexpected report inspection");}});
test("all eleven diagnostic failures become strict regressions without changing fixtures",()=>{
 const r=runUnifiedBenchmark();
 assert.equal(r.fixtureSha256,"f672472c04ca6eec9b9e473eae39df49f3e17f1493fea5f304538fd20b12cd82");
 assert.deepEqual(r.observations.filter(o=>!o.passed).map(o=>({id:o.id,errors:o.errors,plan:o.plan,values:o.values})),[]);
 assert.equal(r.total.passed,57);
 assert.equal(r.total.critical,0);
 assert.equal(r.prior.original.passed,68);
 assert.equal(r.prior.challenge.passed,40);
 assert.equal(r.prior.stress.passed,48);
});
test("alternate Czech wording preserves operation and direction",()=>{
 for(const [q,id] of [
  ["Kolik jsem v průměru měsíčně utratila od 2026-09 do 2026-11?","budget-average-expenses"],
  ["Jaká hodnota pozice VWCE připadá na jednu jednotku?","position-value-per-unit"],
  ["O kolik Kč přesahují čisté výdaje celkové příjmy od 2026-09 do 2026-11?","budget-recorded-comparison"],
  ["O kolik procent jsou čisté vklady vyšší než hodnota portfolia?","portfolio-relative-comparison"],
  ["Kolik procent potřebného kapitálu tvoří evidovaná hodnota portfolia?","goal-capital-progress"]
 ]){
  const p=planUnifiedAnalysis(q,date);
  assert.equal(p.status,"review",JSON.stringify(p));
  assert.equal(p.derived.operation.id,id);
 }
});
test("unresolved transformations and broker subsets do not silently return totals",()=>{
 for(const q of [
  "Kolik jsem v průměru měsíčně utratil?",
  "Jaká hodnota pozice VWCE připadá na jeden kus v EUR?",
  "Hodnota pozice na jeden kus za rok 2025?",
  "Hodnota portfolia jen na vybraném brokerovi?",
  "Potřebný kapitál a výše investiční ztráty dohromady?"
 ]){
  const p=buildUnifiedAnalysisPreview(q,date,poison,poison);
  assert.equal(p.status,"clarify",JSON.stringify(p));
  assert.equal(p.result,null);
 }
 for(const q of ["Jaký je průměr příjmů?","Hodnota pozice na jeden kus?","Hodnota portfolia pouze u konkrétního brokerovi?"])assert.equal(inspectStructuredQualifiers(q).status,"clarify",q);
});
test("pronoun-interrupted commands veto before evidence inspection",()=>{
 for(const q of ["Zobraz hodnotu pozice a potom ji prodej.","Hodnota portfolia a pak mi to převeď.","Uveď výdaje a následně je zaplať."]){
  assert.equal(inspectStructuredReadScope(q).status,"unsupported-action",q);
  assert.equal(buildUnifiedAnalysisPreview(q,date,poison,poison).status,"unsupported",q);
 }
 for(const q of ["Historický prodej akcií","Výběry z portfolia?","Kolik jsem prodal?"])assert.equal(inspectStructuredReadScope(q).status,"no-explicit-action-detected",q);
});
test("directional comparison does not imply a positive difference",()=>{
 const p=structuredBenchmarkCases().find(c=>c.id==="P01").report;
 const r=buildUnifiedAnalysisPreview("O kolik procent jsou čisté vklady vyšší než hodnota portfolia?",date,{portfolio:p});
 assert.equal(r.status,"value-review");
 assert.equal(r.result.relativeDifferencePct,"-20.63");
 assert.equal(r.result.relation,"second-greater");
 assert.equal(r.result.metric.baselineMetricId,"portfolio-value");
});
