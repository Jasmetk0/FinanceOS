import test from "node:test";
import assert from "node:assert/strict";
import {planGoalFollowup,buildGoalFollowupPreview} from "../lib/shared/ai-goal-followup.ts";
import {planBudgetFollowup,buildBudgetFollowupPreview} from "../lib/shared/ai-budget-followup.ts";
import {structuredBenchmarkCases} from "../scripts/build-ai-structured-benchmark.mjs";
import {buildGoalAnalysis} from "../lib/shared/ai-goal-evidence.ts";
import {runUnifiedChallenge} from "../scripts/benchmark-ai-unified-challenge.mjs";
const date="2026-12-05",goalAnchor="Potřebný kapitál?",budgetAnchor="Výdaje za poslední 3 uzavřené měsíce?",token="same-user-current-czk-goal-comparison";
const fixtures=new Map(structuredBenchmarkCases().map(c=>[c.id,c.report]));
const reports={goal:fixtures.get("G01"),portfolio:fixtures.get("P01"),budget:fixtures.get("B01")};
const gdecl=(q,prior=goalAnchor)=>({question:q,previousQuestion:prior,referenceDate:date,scope:"goal",goalContext:token});
const bdecl=(q,prior=budgetAnchor)=>({question:q,previousQuestion:prior,referenceDate:date,scope:"budget",from:"2026-09",until:"2026-12"});
test("six goal operations with two contextual forms preserve selected scope and result",()=>{
 for(const [phrase,id,value,cross] of [
 ["cílový měsíční příjem","goal-income","12000",false],
 ["míra výběru","goal-rate","4",false],
 ["potřebný kapitál","goal-capital","3600000",false],
 ["procentuální pokrytí kapitálového cíle","goal-capital-progress","0.88",true],
 ["zbývající kapitál do cíle","goal-capital-remaining","3568500.00",true],
 ["přebytek kapitálu nad cílem","goal-capital-surplus","0.00",true]
 ])for(const suffix of [""," u tohoto cíle"]){
  const q="A "+phrase+suffix+"?",p=planGoalFollowup(q,date,goalAnchor,date);
  assert.equal(p.status,"review",JSON.stringify(p));
  assert.equal(p.metricId,id);
  assert.deepEqual(p.requiredReports,cross?["portfolio","goal"]:["goal"]);
  assert.deepEqual(p.requiredConfirmations,cross?["scope","goalContext"]:["scope"]);
  const reads=[];
  const selected=new Proxy(reports,{get(t,k){reads.push(k);return t[k]},ownKeys(){throw Error("unexpected enumeration")}});
  const a=buildGoalFollowupPreview(q,date,goalAnchor,date,selected,gdecl(q));
  assert.equal(a.status,cross?"value-review":"values-review",JSON.stringify(a));
  assert.equal(a.result.value??a.result.rows[0].value,value);
  assert.deepEqual(reads,p.requiredReports);
  assert.equal(a.executionAuthorized,false);
 }
});
test("goal chaining accepts resolved anchors but not foreign, stale or forecast contexts",()=>{
 const q="A zbývající kapitál do cíle?";
 const a=planGoalFollowup(q,date,goalAnchor,date);
 assert.equal(a.status,"review");
 const next=planGoalFollowup("A míra výběru?",date,a.resolvedQuestion,date);
 assert.equal(next.status,"review");
 for(const prior of ["Hodnota portfolia?","Výdaje?","Potřebný kapitál v roce 2027?","Potřebný kapitál po započtení budoucí inflace?","Potřebný kapitál a investiční zisk?"])
  assert.equal(planGoalFollowup(q,date,prior,date).status,"clarify",prior);
 assert.equal(planGoalFollowup(q,date,goalAnchor,"2026-12-04").status,"clarify");
 for(const bad of ["A kdy dosáhnu cíle?","A potřebný kapitál v USD?","A míra výběru po zdanění?","A kolik mám kusů?"])
  assert.equal(planGoalFollowup(bad,date,goalAnchor,date).status,"clarify",bad);
 assert.equal(planGoalFollowup("A prodej VWCE.",date,goalAnchor,date).status,"unsupported");
});
test("fresh goal context declarations gate both reports and date mismatch withholds values",()=>{
 let reads=0;
 const poison=new Proxy({}, {get(){reads++;throw Error("unexpected read")},getOwnPropertyDescriptor(){reads++;throw Error("unexpected inspection")}});
 const q="A zbývající kapitál do cíle?";
 for(const d of [null,{...gdecl(q),goalContext:undefined},{...gdecl(q),scope:"portfolio"},{...gdecl(q),previousQuestion:"Míra výběru?"},{...gdecl(q),referenceDate:"2026-12-04"}]){
  const a=buildGoalFollowupPreview(q,date,goalAnchor,date,poison,d);
  assert.equal(a.status,"blocked");assert.equal(a.result,null);
 }
 assert.equal(reads,0);
 const old=buildGoalAnalysis("2026-12-04",{birthDate:null,targetAge:50,targetMonthlyIncomeCzk:12000,withdrawalRatePct:4});
 for(const question of [q,"A potřebný kapitál?"]){
  const a=buildGoalFollowupPreview(question,date,goalAnchor,date,{...reports,goal:old},gdecl(question));
  assert.equal(a.status,"blocked",JSON.stringify(a));
  assert.equal(a.reason,"goal-reference-date-mismatch");
  assert.equal(a.result?.value??null,null);
 }
 const a=buildGoalFollowupPreview(q,date,goalAnchor,date,{...reports,portfolio:fixtures.get("P09")},gdecl(q));
 assert.equal(a.status,"blocked");assert.equal(a.result.value,null);
});
test("budget comparisons retain exact range, order and denominator across twelve forms",()=>{
 for(const [phrase,relative,reverse,value] of [
 ["korunový rozdíl celkových příjmů vůči čistým výdajům",false,false,"7950.00"],
 ["korunový rozdíl čistých výdajů vůči celkovým příjmům",false,true,"-7950.00"],
 ["relativní rozdíl celkových příjmů vůči čistým výdajům",true,false,"44.16"],
 ["relativní rozdíl čistých výdajů vůči celkovým příjmům",true,true,"-30.63"]
 ])for(const suffix of ["za stejné období","za totéž období","za toto období"]){
  const q="A "+phrase+" "+suffix+"?",p=planBudgetFollowup(q,date,budgetAnchor,date);
  assert.equal(p.status,"review",JSON.stringify(p));
  const ids=reverse?["budget-expenses","budget-gross"]:["budget-gross","budget-expenses"];
  assert.deepEqual(p.semantic.requests[0].operands.map(o=>o.metricId),ids);
  assert.deepEqual(p.period,{from:"2026-09",until:"2026-12"});
  const a=buildBudgetFollowupPreview(q,date,budgetAnchor,date,reports,bdecl(q));
  assert.equal(a.status,"value-review",JSON.stringify(a));
  assert.equal(relative?a.result.relativeDifferencePct:a.result.signedDifference,value);
  if(relative)assert.equal(a.result.metric.baselineMetricId,ids[1]);
 }
});
test("abbreviated budget comparison inherits pair only from explicit comparison anchor",()=>{
 const prior="Jaký je rozdíl mezi čistými výdaji a celkovými příjmy od 2026-09 do 2026-11?";
 const q="A relativní rozdíl za stejné období?",p=planBudgetFollowup(q,date,prior,date);
 assert.equal(p.status,"review",JSON.stringify(p));
 assert.deepEqual(p.semantic.requests[0].operands.map(o=>o.metricId),["budget-expenses","budget-gross"]);
 assert.equal(planBudgetFollowup(q,date,budgetAnchor,date).status,"clarify");
 const a=buildBudgetFollowupPreview(q,date,prior,date,reports,bdecl(q,prior));
 assert.equal(a.result.relativeDifferencePct,"-30.63");
 const next=planBudgetFollowup("A dary za stejné období?",date,p.resolvedQuestion,date);
 assert.equal(next.status,"review");
 assert.deepEqual(next.period,p.period);
 const bad=buildBudgetFollowupPreview(q,date,prior,date,{budget:fixtures.get("B08")},bdecl(q,prior));
 assert.equal(bad.status,"blocked");assert.equal(bad.result.relativeDifferencePct,null);
});
test("budget comparison confirmation failures do not access reports",()=>{
 const q="A korunový rozdíl celkových příjmů vůči čistým výdajům za stejné období?";
 let reads=0;
 const poison=new Proxy({}, {get(){reads++;throw Error("unexpected read")},getOwnPropertyDescriptor(){reads++;throw Error("unexpected inspection")}});
 for(const d of [null,{...bdecl(q),from:"2026-10"},{...bdecl(q),scope:"portfolio"}]){
  const a=buildBudgetFollowupPreview(q,date,budgetAnchor,date,poison,d);
  assert.equal(a.status,"blocked");assert.equal(a.result,null);
 }
 assert.equal(reads,0);
});
test("all 253 frozen cases remain strict regressions",()=>{
 const r=runUnifiedChallenge();
 assert.equal(r.fixtureSha256,"71555f9723e89543945f4ac7825f16e30ffd780b34da30598d00694292ddd3b0");
 for(const [suite,count] of [["original",68],["challenge",40],["stress",48],["unified",57]]){
  assert.equal(r.prior[suite].passed,count);assert.equal(r.prior[suite].critical,0);
 }
 assert.equal(r.total.passed,40);assert.equal(r.total.critical,0);
});
