import test from "node:test";
import assert from "node:assert/strict";
import {planFinancialQuestionBatch} from "../lib/shared/ai-financial-question-batch.ts";
import {buildFinancialQuestionBatchPreview} from "../lib/shared/ai-financial-question-batch-preview.ts";
import {structuredBenchmarkCases} from "../scripts/build-ai-structured-benchmark.mjs";
const date="2026-12-05";
const plan=q=>planFinancialQuestionBatch(q,date);
const clauses=["Hodnota portfolia a investiční zisk?","Měsíční průměr čistých výdajů od 2026-09 do 2026-11?","Kolik kapitálu chybí do cíle při evidované hodnotě portfolia?","Hodnota pozice VWCE na jeden kus?"];
const join=(qs,separator)=>qs.map(q=>q.slice(0,-1)).join(separator)+"?";
test("explicit additive connectors yield the same separate meanings as question marks",()=>{
 const expected=plan(clauses.join(" "));
 assert.equal(expected.boundaryMode,"question-marks");
 for(const separator of [" a zároveň "," a také "," a dále "," a navíc ",", a zároveň "," A DALE "]){
  const p=plan(join(clauses,separator));
  assert.equal(p.status,"review",JSON.stringify(p));
  assert.equal(p.boundaryMode,"additive-connectors");
  assert.deepEqual(p.items,expected.items);
  assert.deepEqual(p.requiredReports,expected.requiredReports);
  assert.deepEqual(p.confirmationRequirements,expected.confirmationRequirements);
  assert.equal(p.requestCount,5);
 }
});
test("comparison operands and canonical metric lists stay inside the original clause",()=>{
 const qs=["Jaký je rozdíl mezi hodnotou portfolia a čistými vklady?","Běžné příjmy, dary, úroky a cashback?"];
 const p=plan(join(qs," a zároveň "));
 assert.equal(p.status,"review",JSON.stringify(p));
 assert.deepEqual(p.items.map(i=>i.question),qs);
 assert.deepEqual(p.items[0].semantic.requests.map(r=>r.operation.id),["portfolio-recorded-comparison"]);
 assert.deepEqual(p.items[1].semantic.requests.map(r=>r.operation.id),["budget-income","budget-gifts","budget-interest","budget-cashback"]);
 assert.equal(p.requestCount,5);
});
test("bare conjunctions, restrictive scope, alternatives and mixed boundaries do not become independent requests",()=>{
 for(const q of [
 "Výdaje a hodnota portfolia?",
 "Jaký je rozdíl mezi hodnotou portfolia a čistými vklady?",
 "Výdaje, hodnota portfolia?",
 "Výdaje pouze za jídlo a také hodnota portfolia?",
 "Výdaje a také hodnota portfolia pokud mám zisk?",
 "Výdaje nebo dary a také hodnota portfolia?",
 "Výdaje? Hodnota portfolia a také dary?",
 "Výdaje a také dary a také úroky a také cashback a také hodnota portfolia?",
 "Výdaje a zároveň „Hodnota portfolia“?"
 ]){
  const p=plan(q);
  assert.equal(p.status,"clarify",JSON.stringify(p));
  assert.equal(p.boundaryMode,null);
  assert.deepEqual(p.items,[]);
  assert.deepEqual(p.requiredReports,[]);
 }
});
test("dependent, unrecognized and action clauses suppress the whole batch",()=>{
 for(const q of ["Výdaje a také co z toho dary?","Výdaje a zároveň nesrozumitelný dotaz?","Výdaje a dále průměrné měsíční výdaje?"]){
  const p=plan(q);
  assert.equal(p.status,"clarify",JSON.stringify(p));
  assert.deepEqual(p.items,[]);
  assert.deepEqual(p.failures.map(f=>f.index),[1]);
 }
 const p=plan("Výdaje a zároveň prodej VWCE?");
 assert.equal(p.status,"unsupported");
 assert.deepEqual(p.items,[]);
});
test("additive batches execute with the same exact clause declarations and isolated reports",()=>{
 const fixtures=new Map(structuredBenchmarkCases().map(c=>[c.id,c.report]));
 const q=join(clauses," a zároveň ");
 const declarations={0:{question:clauses[0],scope:"portfolio"},1:{question:clauses[1]},2:{question:clauses[2],goalContext:"same-user-current-czk-goal-comparison"},3:{question:clauses[3],ticker:"VWCE"}};
 const reports={0:{portfolio:fixtures.get("P01")},1:{budget:fixtures.get("B01")},2:{portfolio:fixtures.get("P01"),goal:fixtures.get("G01")},3:{position:fixtures.get("S01")}};
 const a=buildFinancialQuestionBatchPreview(q,date,reports,declarations);
 const b=buildFinancialQuestionBatchPreview(clauses.join(" "),date,reports,declarations);
 assert.equal(a.status,"values-review",JSON.stringify(a));
 assert.equal(a.returnedRequestCount,5);
 assert.deepEqual(a.results,b.results);
 let reads=0;
 const poison=new Proxy({}, {get(){reads++;throw Error("unexpected read")},getOwnPropertyDescriptor(){reads++;throw Error("unexpected inspection")}});
 const blocked=buildFinancialQuestionBatchPreview(q,date,poison,{...declarations,3:{question:clauses[3],ticker:"IREN"}});
 assert.equal(blocked.status,"blocked");
 assert.equal(blocked.reason,"batch-confirmations-unresolved");
 assert.deepEqual(blocked.results,[]);
 assert.equal(reads,0);
});
