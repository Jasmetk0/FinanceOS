import test from "node:test";
import assert from "node:assert/strict";
import {parseBudgetAverageLanguage,splitExplicitClosedMonthSuffix,normalizeFinancialLanguage} from "../lib/shared/ai-compositional-budget-language.ts";
import {planUnifiedAnalysis,buildUnifiedAnalysisPreview} from "../lib/shared/ai-unified-analysis.ts";
import {structuredBenchmarkCases} from "../scripts/build-ai-structured-benchmark.mjs";
import {runUnifiedChallenge} from "../scripts/benchmark-ai-unified-challenge.mjs";
const date="2026-12-05";
const fixtures=new Map(structuredBenchmarkCases().map(c=>[c.id,c.report]));
const metrics=[
 {operand:"expenses",nom:"čisté výdaje",gen:"čistých výdajů",value:"6000.25"},
 {operand:"gross",nom:"celkové příjmy",gen:"celkových příjmů",value:"8650.25"},
 {operand:"net",nom:"čisté cash flow",gen:"čistého cash flow",value:"2650.00"}
];
const frames=[
 ["average-adjective",m=>"Průměrné měsíční "+m.nom],
 ["average-imperative",m=>"Uveď průměrné měsíční "+m.nom],
 ["average-noun",m=>"Měsíční průměr "+m.gen],
 ["average-amount",m=>"Kolik činí měsíční průměr "+m.gen],
 ["average-question",m=>"Jaký je měsíční průměr "+m.gen],
 ["average-past",m=>"Jaký byl průměr "+m.gen+" za měsíc"]
];
const periods=["za poslední 3 uzavřené měsíce","za uplynulé 3 ukončené měsíce","od 2026-09 do 2026-11"];
test("independent language slots compose 54 question variants with identical financial meaning",()=>{
 const unique=new Set();
 for(const metric of metrics)for(const [frameId,frame] of frames)for(const period of periods){
  const q=frame(metric)+" "+period+"?";
  unique.add(q);
  const parsed=parseBudgetAverageLanguage(q);
  assert.ok(parsed,q);
  assert.equal(parsed.operand,metric.operand,q);
  assert.equal(parsed.frameId,frameId,q);
  assert.equal(parsed.periodText,normalizeFinancialLanguage(period));
  assert.equal(parsed.financialDataRead,false);
  assert.equal(parsed.semanticVerified,false);
  const plan=planUnifiedAnalysis(q,date);
  assert.equal(plan.status,"review",JSON.stringify(plan));
  assert.equal(plan.mode,"derived");
  assert.deepEqual(plan.requiredReports,["budget"]);
  assert.deepEqual(plan.derived.period.range,{from:"2026-09",until:"2026-12"});
  const reads=[];
  const reports=new Proxy({budget:fixtures.get("B01")},{get(target,key){reads.push(key);return target[key]},ownKeys(){throw Error("must not enumerate reports")}});
  const result=buildUnifiedAnalysisPreview(q,date,reports);
  assert.equal(result.status,"value-review",JSON.stringify(result));
  assert.equal(result.result.metric.id,"budget-average-"+metric.operand);
  assert.equal(result.result.value,metric.value,q);
  assert.equal(result.result.metric.unit,"CZK/month");
  assert.deepEqual(reads,["budget"]);
  assert.equal(result.executionAuthorized,false);
 }
 assert.equal(unique.size,54);
});
test("legacy idioms and single-month period keep their exact operands and scope",()=>{
 for(const [q,operand] of [["Kolik jsem v průměru měsíčně utratila od 2026-09 do 2026-11?","expenses"],["Kolik korun měsíčně v průměru zbývalo z čistého cash flow od 2026-09 do 2026-11?","net"],["Jaké čisté cash flow připadá průměrně na měsíc od 2026-09 do 2026-11?","net"],["Jaké byly výdaje v měsíčním průměru od 2026-09 do 2026-11?","expenses"]]){
  assert.equal(parseBudgetAverageLanguage(q)?.operand,operand,q);
 }
 const r=buildUnifiedAnalysisPreview("Měsíční průměr výdajů za minulý měsíc?",date,{budget:fixtures.get("B08")});
 assert.equal(r.status,"value-review",JSON.stringify(r));
 assert.equal(r.result.value,"6000.25");
 assert.deepEqual(r.result.months,["2026-11"]);
});
test("unknown operands, additional constraints and unresolved periods are not silently discarded",()=>{
 const poison=new Proxy({}, {get(){throw Error("unexpected report access")},getOwnPropertyDescriptor(){throw Error("unexpected report inspection")}});
 for(const q of ["Měsíční průměr výdajů a darů za poslední 3 uzavřené měsíce?","Měsíční průměr výdajů pouze za jídlo od 2026-09 do 2026-11?","Měsíční průměr výdajů od 2026-09 do 2026-11 v EUR?","Měsíční průměr výdajů?","Měsíční průměr výdajů za poslední 3 měsíce?","Měsíční průměr hodnoty portfolia od 2026-09 do 2026-11?"]){
  assert.equal(parseBudgetAverageLanguage(q),null,q);
  const r=buildUnifiedAnalysisPreview(q,date,poison,poison);
  assert.equal(r.status,"clarify",JSON.stringify(r));
  assert.equal(r.result,null);
 }
 assert.equal(splitExplicitClosedMonthSuffix("od 2026-09 do 2026-11"),null);
 assert.equal(buildUnifiedAnalysisPreview("Měsíční průměr výdajů od 2026-15 do 2026-16?",date,poison,poison).status,"clarify");
 assert.equal(buildUnifiedAnalysisPreview("Měsíční průměr výdajů od 2026-09 do 2026-11 a smaž záznamy.",date,poison,poison).status,"unsupported");
});
test("recognized language does not override exact evidence coverage",()=>{
 for(const budget of [fixtures.get("B10"),fixtures.get("B08"),null]){
  const r=buildUnifiedAnalysisPreview("Měsíční průměr výdajů za uplynulé 3 ukončené měsíce?",date,{budget});
  assert.equal(r.status,"blocked",JSON.stringify(r));
  assert.equal(r.result?.value??null,null);
 }
});
test("all 253 frozen cases remain strict regressions",()=>{
 const r=runUnifiedChallenge();
 assert.equal(r.fixtureSha256,"71555f9723e89543945f4ac7825f16e30ffd780b34da30598d00694292ddd3b0");
 for(const [suite,count] of [["original",68],["challenge",40],["stress",48],["unified",57]]){
  assert.equal(r.prior[suite].passed,count);
  assert.equal(r.prior[suite].critical,0);
 }
 assert.equal(r.total.passed,40);
 assert.equal(r.total.critical,0);
});
