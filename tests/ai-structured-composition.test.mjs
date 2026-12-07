import test from "node:test";
import assert from "node:assert/strict";
import {matchStructuredMetricHints,matchComposedMetricHints} from "../lib/shared/ai-structured-metric-hints.ts";
import {buildStructuredQuery} from "../lib/shared/ai-structured-query.ts";
import {runStructuredChallenge} from "../scripts/benchmark-ai-structured-challenge.mjs";
const date="2026-12-05",route=scope=>({summary:"intent-routing-v1",evidenceIds:[scope]});
test("independent coordinated clauses preserve explicit metrics and add scoped paraphrases",()=>{
 for(const [scope,q,ids] of [
  ["budget","Dary a částka, která mi zůstala po útratě.",["budget-gifts","budget-net"]],
  ["budget","Výdaje a kolik zbylo po zaplacení spotřeby?",["budget-expenses","budget-net"]],
  ["portfolio","Externí odměny a peněžní výsledek investování.",["portfolio-rewards","portfolio-profit"]],
  ["goal","Potřebný kapitál a roční podíl, který jsem stanovil k čerpání.",["goal-rate","goal-capital"]]
 ]){
  const p=buildStructuredQuery(q,date,route(scope));
  assert.deepEqual(p.metricCandidates.map(m=>m.id),ids,q);
  assert.equal(p.metricHintSource,"composed",q);
  assert.equal(p.status,"review",q);
  assert.equal(p.executionAuthorized,false);
 }
});
test("ambiguous, unknown and dependent components cannot introduce new candidates",()=>{
 const allowed=["budget-gifts","budget-net","budget-expenses"];
 for(const q of ["Dary nebo částka, která mi zbyla po výdajích.","Dary a to další číslo a částka, která mi zbyla po výdajích.","Dary a nevím co."]){
  const p=matchComposedMetricHints(q,allowed);
  assert.deepEqual(p,matchStructuredMetricHints(q,allowed),q);
 }
 const p=buildStructuredQuery("Jak velký kapitál odpovídá deklarovanému příjmu a míře výběru?",date,route("goal"));
 assert.deepEqual(p.metricCandidates.map(m=>m.id),["goal-capital"]);
 assert.equal(p.metricHintSource,"paraphrase");
});
test("all seven remaining challenge failures become exact without changing either benchmark",()=>{
 const r=runStructuredChallenge();
 assert.equal(r.original.total.passed,68,JSON.stringify(r.original.failed));
 assert.equal(r.original.total.critical,0);
 assert.equal(r.total.critical,0,JSON.stringify(r.observations.filter(o=>o.critical)));
 assert.equal(r.total.passed,40,JSON.stringify(r.observations.filter(o=>!o.passed)));
});
