import test from "node:test";
import assert from "node:assert/strict";
import {buildStructuredQuery} from "../lib/shared/ai-structured-query.ts";
import {structuredBenchmarkCases,REFERENCE_DATE} from "../scripts/build-ai-structured-benchmark.mjs";
import {runCase} from "../scripts/benchmark-ai-structured.mjs";
import {runStructuredChallenge} from "../scripts/benchmark-ai-structured-challenge.mjs";

const route=scope=>({summary:"intent-routing-v1",evidenceIds:[scope]});
const fixtures=new Map(structuredBenchmarkCases().map(c=>[c.id,c]));
test("independent foreign paraphrases block partial answers in every supported scope",()=>{
 const probes=[
  ["B01","Dary a korunový výsledek investování."],
  ["P01","Hodnota portfolia a roční podíl, který jsem stanovil k čerpání."],
  ["G01","Potřebný kapitál a kolik korun jsem zatím v mínusu na otevřené držbě?"],
  ["S01","Hodnota pozice VWCE a jak velký přebytek peněz zůstal po zaplacení spotřeby?"],
  ["B01","Cashback; na kolik korun jsou oceněny všechny investiční účty?"],
  ["P01","Externí odměny, kolik jednotlivých podílů tohoto titulu mám?"]
 ];
 for(const [id,question] of probes){
  const base=fixtures.get(id);
  const p=buildStructuredQuery(question,REFERENCE_DATE,route(base.scope));
  assert.equal(p.status,"clarify",question);
  assert.ok(p.blockers.includes("cross-scope-metrics"),question);
  assert.equal(p.executionAuthorized,false);
  const result=runCase({...base,id:"scope-"+id,question,expected:{mode:"withhold",statuses:["clarify"]}});
  assert.equal(result.passed,true,JSON.stringify(result));
  assert.equal(result.returned,0,question);
 }
});
test("local coordinated requests and dependent phrases keep their supported candidates",()=>{
 for(const [scope,q,ids] of [
  ["budget","Dary a částka, která mi zůstala po útratě.",["budget-gifts","budget-net"]],
  ["portfolio","Externí odměny a korunový výsledek investování.",["portfolio-rewards","portfolio-profit"]],
  ["goal","Jak velký majetek odpovídá nastavenému příjmu a sazbě?",["goal-capital"]],
  ["position","Hodnota pozice a počet kusů?",["position-value","position-quantity"]]
 ]){
  const p=buildStructuredQuery(q,REFERENCE_DATE,route(scope));
  assert.ok(!p.blockers.includes("cross-scope-metrics"),q);
  assert.deepEqual(p.metricCandidates.map(m=>m.id),ids,q);
  assert.equal(p.status,"review",q);
 }
});
test("both existing frozen benchmarks retain all 108 passes and zero critical errors",()=>{
 const r=runStructuredChallenge();
 assert.equal(r.original.total.passed,68,JSON.stringify(r.original.failed));
 assert.equal(r.original.total.critical,0);
 assert.equal(r.total.passed,40,JSON.stringify(r.observations.filter(o=>!o.passed)));
 assert.equal(r.total.critical,0);
});
