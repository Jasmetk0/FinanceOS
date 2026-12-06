import test from "node:test";
import assert from "node:assert/strict";
import {planFinancialQuestionBatch,MAX_BATCH_QUESTIONS} from "../lib/shared/ai-financial-question-batch.ts";
import {planUnifiedAnalysis} from "../lib/shared/ai-unified-analysis.ts";
import {runUnifiedChallenge} from "../scripts/benchmark-ai-unified-challenge.mjs";
const date="2026-12-05";
const plan=q=>planFinancialQuestionBatch(q,date);
const clauses=[
 "Hodnota portfolia a investiční zisk?",
 "Měsíční průměr čistých výdajů od 2026-09 do 2026-11?",
 "Kolik kapitálu chybí do cíle při evidované hodnotě portfolia?",
 "Hodnota pozice VWCE na jeden kus?"
];
test("batch combines canonical and derived requests without merging their contexts",()=>{
 const p=plan(clauses.join(" "));
 assert.equal(p.status,"review",JSON.stringify(p));
 assert.equal(p.items.length,4);
 assert.equal(p.requestCount,5);
 assert.deepEqual(p.items.map(i=>i.question),clauses);
 assert.deepEqual(p.items.map(i=>i.index),[0,1,2,3]);
 assert.deepEqual(p.items.map(i=>i.mode),["canonical","derived","derived","derived"]);
 assert.deepEqual(p.items.flatMap(i=>i.semantic.requests.map(r=>r.operation.id)),["portfolio-value","portfolio-profit","budget-average-expenses","goal-capital-remaining","position-value-per-unit"]);
 assert.deepEqual(p.requiredReports,["portfolio","budget","goal","position"]);
 assert.deepEqual(p.confirmationRequirements,[{index:0,required:["scope"]},{index:1,required:[]},{index:2,required:["goalContext"]},{index:3,required:["ticker"]}]);
 for(const item of p.items)assert.deepEqual(item.semantic,planUnifiedAnalysis(item.question,date).semantic);
 for(const key of ["financialDataRead","financialDataFetched","semanticVerified","executionAuthorized","modelUsed"])assert.equal(p[key],false,key);
 assert.equal(p.requiresUserConfirmation,true);
 assert.deepEqual(JSON.parse(JSON.stringify(p)),p);
});
test("distinct requested dates and position mentions are preserved rather than inherited",()=>{
 const q="Výdaje za říjen 2026? Výdaje za listopad 2026? Hodnota pozice VWCE? Hodnota pozice IREN?";
 const p=plan(q);
 assert.equal(p.status,"review",JSON.stringify(p));
 assert.deepEqual(p.requiredReports,["budget","position"]);
 assert.deepEqual(p.items[0].semantic.period,{kind:"explicit-month-range",range:{from:"2026-10",until:"2026-11"}});
 assert.deepEqual(p.items[1].semantic.period,{kind:"explicit-month-range",range:{from:"2026-11",until:"2026-12"}});
 assert.deepEqual(p.items.slice(2).map(i=>i.semantic.identity.mentionedTicker),["VWCE","IREN"]);
 assert.ok(p.items.every(i=>i.semantic.identity.confirmed===false));
 assert.deepEqual(p.confirmationRequirements,[{index:0,required:["scope"]},{index:1,required:["scope"]},{index:2,required:["scope","ticker"]},{index:3,required:["scope","ticker"]}]);
});
test("a missing or unresolved clause cannot be silently omitted",()=>{
 for(const [q,index] of [
  ["Výdaje? Nesrozumitelný dotaz? Hodnota portfolia?",1],
  ["Hodnota portfolia? Průměrné měsíční výdaje?",1],
  ["Hodnota portfolia? Hodnota portfolia a potřebný kapitál?",1],
  ["Výdaje? A co z toho dary?",1],
  ["Hodnota portfolia? Hodnota pozice ve stejném období?",1]
 ]){
  const p=plan(q);
  assert.equal(p.status,"clarify",JSON.stringify(p));
  assert.equal(p.reason,"unresolved-clause");
  assert.deepEqual(p.failures.map(f=>f.index),[index]);
  assert.deepEqual(p.items,[]);
  assert.deepEqual(p.requiredReports,[]);
  assert.deepEqual(p.confirmationRequirements,[]);
  assert.equal(p.requestCount,0);
 }
});
test("actions veto the whole batch and boundaries are deliberately narrow",()=>{
 for(const q of ["Výdaje? Prodej VWCE?","Hodnota portfolia? Ukaž výdaje a pak je smaž?"]){
  const p=plan(q);
  assert.equal(p.status,"unsupported");
  assert.deepEqual(p.items,[]);
  assert.deepEqual(p.requiredReports,[]);
 }
 for(const q of ["Výdaje?","Výdaje?? Hodnota portfolia?","Výdaje? Hodnota portfolia","Výdaje; Hodnota portfolia?","Výdaje? „Hodnota portfolia?“","Výdaje, hodnota portfolia?","Výdaje? Hodnota portfolia? Dary? Úroky? Cashback?"]){
  const p=plan(q);
  assert.equal(p.status,"clarify",q);
  assert.deepEqual(p.items,[]);
 }
 assert.equal(MAX_BATCH_QUESTIONS,4);
 assert.throws(()=>planFinancialQuestionBatch("Výdaje? Hodnota portfolia?","2026-02-31"),/Invalid question period/);
 assert.throws(()=>plan(null),/Invalid batch question/);
});
test("repeat requests preserve separate clause identity and fresh meaning",()=>{
 const q="Výdaje? Výdaje?";
 const p=plan(q);
 assert.equal(p.status,"review");
 assert.deepEqual(p.requiredReports,["budget"]);
 assert.equal(p.requestCount,2);
 assert.deepEqual(p.items.map(i=>i.index),[0,1]);
 assert.deepEqual(p.items[0].semantic,p.items[1].semantic);
 p.items[0].semantic.requests[0].operation.id="goal-capital";
 assert.equal(p.items[1].semantic.requests[0].operation.id,"budget-expenses");
 assert.equal(plan(q).items[0].semantic.requests[0].operation.id,"budget-expenses");
});
test("all 253 frozen cases remain strict regressions on the unchanged single-question path",()=>{
 const r=runUnifiedChallenge();
 assert.equal(r.fixtureSha256,"71555f9723e89543945f4ac7825f16e30ffd780b34da30598d00694292ddd3b0");
 for(const [suite,count] of [["original",68],["challenge",40],["stress",48],["unified",57]]){
  assert.equal(r.prior[suite].passed,count);
  assert.equal(r.prior[suite].critical,0);
 }
 assert.equal(r.total.passed,40);
 assert.equal(r.total.critical,0);
});
