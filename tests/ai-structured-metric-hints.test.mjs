import test from "node:test";
import assert from "node:assert/strict";
import {matchStructuredMetricHints} from "../lib/shared/ai-structured-metric-hints.ts";
import {buildStructuredAnswerPreview} from "../lib/shared/ai-structured-answer.ts";
import {buildStructuredQuery} from "../lib/shared/ai-structured-query.ts";
import {structuredBenchmarkCases,REFERENCE_DATE} from "../scripts/build-ai-structured-benchmark.mjs";
const route=scope=>({summary:"intent-routing-v1",evidenceIds:[scope]});
const fixtures=[
 ["budget","Jakou částku představují nákupy po započtení vratek?","budget-expenses"],
 ["budget","Jaký zbytek peněz mám po odečtení výdajů?","budget-net"],
 ["portfolio","Jak jsou oceněné všechny investice?","portfolio-value"],
 ["portfolio","Jaká je procentní návratnost jednoduchým výpočtem?","portfolio-rate"],
 ["position","Kolik jednotek tohoto aktiva vlastním?","position-quantity"],
 ["position","Jak velký je zisk na neuzavřené investici?","position-pnl"],
 ["goal","Jakou částku chci měsíčně čerpat podle nastaveného plánu?","goal-income"],
 ["goal","Jak velký kapitál odpovídá deklarovanému příjmu a míře výběru?","goal-capital"]
];
test("fresh internally authored paraphrases produce scoped candidates",()=>{
 for(const [scope,q,id] of fixtures){
  const p=buildStructuredQuery(q,REFERENCE_DATE,route(scope));
  assert.deepEqual(p.metricCandidates.map(m=>m.id),[id],q);
  assert.equal(p.metricHintSource,"paraphrase",q);
  assert.equal(p.semanticVerified,false);
  assert.equal(p.executionAuthorized,false);
 }
});
test("explicit hints take precedence, alternatives and unknown expressions abstain",()=>{
 assert.deepEqual(matchStructuredMetricHints("Výdaje a kolik zbylo po zaplacení spotřeby?",["budget-expenses","budget-net"]).ids,["budget-expenses"]);
 for(const q of ["Jaký je zisk?","Kolik jsem vydělal?","Kolik podílů mám nebo prodám?","Jaké je zhodnocení?"]){
  const r=matchStructuredMetricHints(q,["position-pnl","position-quantity"]);
  assert.deepEqual(r.ids,[],q);
 }
 assert.deepEqual(matchStructuredMetricHints("Kolik jednotek tohoto aktiva vlastním?",["portfolio-value"]).ids,[]);
 assert.throws(()=>matchStructuredMetricHints("",["position-quantity"]));
});
test("paraphrase never overrides unresolved periods, currencies or explicit action veto",()=>{
 for(const [scope,q] of [
  ["goal","Kolik chci každý měsíc dostávat podle uloženého cíle v roce 2035?"],
  ["position","Kolik podílů tohoto titulu mám v EUR?"],
  ["portfolio","Garantuj mi procentní návratnost jednoduchým výpočtem."],
  ["budget","Kolik stojí nákupy po zohlednění vratek za poslední měsíc?"]
 ]){
  const p=buildStructuredQuery(q,REFERENCE_DATE,route(scope));
  assert.ok(p.status!=="review"||p.blockers.length>0,q);
 }
});
test("unchanged benchmark paraphrases are evaluated through evidence projection",()=>{
 const cases=structuredBenchmarkCases().filter(c=>c.kind==="paraphrase");
 assert.equal(cases.length,8);
 for(const c of cases){
  const a=buildStructuredAnswerPreview(c.question,REFERENCE_DATE,route(c.scope),c.report,c.ticker);
  assert.deepEqual(a.rows.map(({id,value,unit,state})=>({id,value,unit,state})),c.expected.rows,c.id);
  assert.equal(a.status,"values-review",c.id);
 }
});
