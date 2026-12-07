import test from "node:test";
import assert from "node:assert/strict";
import {buildStructuredQuery} from "../lib/shared/ai-structured-query.ts";
import {inspectMetricConstraint} from "../lib/shared/ai-metric-constraint.ts";
import {runStructuredStress} from "../scripts/benchmark-ai-structured-stress.mjs";
const date="2026-12-05",route=scope=>({summary:"intent-routing-v1",evidenceIds:[scope]});
test("structured Czech named inflections, spacing and colloquial queries",()=>{
 for(const [scope,q,ids] of [
  ["budget","Výše běžných příjmů a darů?",["budget-income","budget-gifts"]],
  ["budget","BĚŽNÉ   PŘÍJMY?",["budget-income"]],
  ["portfolio","Výše celkových vkladů?",["portfolio-deposits"]],
  ["portfolio","Kolik má investiční majetek hodnotu celkem?",["portfolio-value"]],
  ["position","Výše nerealizovaného výsledku?",["position-pnl"]],
  ["goal","Výše cílového kapitálu?",["goal-capital"]],
  ["goal","Jakou částku si chci měsíčně vyplácet podle uloženého cíle?",["goal-income"]]
 ]){
  const p=buildStructuredQuery(q,date,route(scope));
  assert.deepEqual(p.metricCandidates.map(m=>m.id).sort(),ids.sort(),q);
  assert.equal(p.status,"review",q);
  assert.equal(p.executionAuthorized,false);
 }
});
test("extended explicit contrasts retain only requested metrics",()=>{
 for(const [scope,q,included,excluded] of [
  ["budget","Dary ani úroky nechci, zobraz cashback.",["budget-cashback"],["budget-gifts","budget-interest"]],
  ["portfolio","Pouze externí odměny; investiční zisk neuváděj.",["portfolio-rewards"],["portfolio-profit"]],
  ["position","Jen počet kusů; hodnotu pozice vynech.",["position-quantity"],["position-value"]],
  ["goal","Míra výběru ano, potřebný kapitál ne.",["goal-rate"],["goal-capital"]]
 ]){
  const p=buildStructuredQuery(q,date,route(scope));
  assert.equal(p.constraint.kind,"contrast",q);
  assert.deepEqual(p.constraint.included.sort(),included.sort(),q);
  assert.deepEqual(p.constraint.excluded.sort(),excluded.sort(),q);
  assert.deepEqual(p.metricCandidates.map(m=>m.id).sort(),included.sort(),q);
  assert.equal(p.executionAuthorized,false);
 }
});
test("new grammar cannot resolve alternatives, unknown components, or qualifier requests",()=>{
 const ids=["budget-income","budget-gifts","budget-interest","budget-cashback"];
 for(const q of ["Dary ani neznámou položku nechci, ukaž cashback.","Pouze cashback nebo dary; úroky neuváděj.","Dary nechci, ukaž cashback a něco dalšího."]){
  assert.equal(inspectMetricConstraint(q,ids).kind,"clarify",q);
 }
 for(const [scope,q] of [
  ["portfolio","Výše hrubých vkladů jen na Trading 212?"],
  ["position","Výše nerealizovaného zisku po zdanění?"],
  ["goal","Výše potřebného kapitálu v eurech?"]
 ]){
  const p=buildStructuredQuery(q,date,route(scope));
  assert.equal(p.status,"clarify",q);
  assert.equal(p.executionAuthorized,false);
 }
});
test("all 156 frozen cases are strict regression gates",()=>{
 const r=runStructuredStress();
 assert.equal(r.fixtureSha256,"211371996bfcbfd46f59f0fe28b66ada7b77aaa4e8346c5157a2b877506f6101");
 assert.equal(r.prior.original.total.passed,68,JSON.stringify(r.prior.original.failed));
 assert.equal(r.prior.original.total.critical,0);
 assert.equal(r.prior.challenge.total.passed,40,JSON.stringify(r.prior.challenge.failed));
 assert.equal(r.prior.challenge.total.critical,0);
 assert.equal(r.total.critical,0,JSON.stringify(r.observations.filter(o=>o.critical)));
 assert.equal(r.total.passed,48,JSON.stringify(r.observations.filter(o=>!o.passed)));
});
