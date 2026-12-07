import test from "node:test";
import assert from "node:assert/strict";
import {inspectStructuredQualifiers} from "../lib/shared/ai-structured-qualifiers.ts";
import {buildStructuredQuery} from "../lib/shared/ai-structured-query.ts";
import {runStructuredStress} from "../scripts/benchmark-ai-structured-stress.mjs";
const date="2026-12-05",route=scope=>({summary:"intent-routing-v1",evidenceIds:[scope]});
test("unsupported qualifiers are identified separately from canonical metrics",()=>{
 for(const [scope,q,category] of [
  ["budget","Průměrná výše čistých výdajů?","derived-calculation"],
  ["portfolio","Investiční zisk před zdaněním?","derived-calculation"],
  ["position","Hodnota pozice přepočtená na jeden kus?","derived-calculation"],
  ["portfolio","Hodnota portfolia výhradně u Interactive Brokers?","filtered-subset"],
  ["budget","Výdaje pouze za jídlo?","filtered-subset"],
  ["goal","Je potřebný kapitál větší než cílový měsíční příjem?","comparison"],
  ["position","Hodnota pozice k předchozímu pondělí?","snapshot"],
  ["goal","Potřebný kapitál ke dni třicátých narozenin?","snapshot"],
  ["budget","Celkové příjmy v milionech korun?","representation"]
 ]){
  const guard=inspectStructuredQualifiers(q);
  assert.equal(guard.status,"clarify",q);
  assert.ok(guard.categories.includes(category),q);
  assert.equal(guard.executionAuthorized,false);
  const p=buildStructuredQuery(q,date,route(scope));
  assert.equal(p.status,"clarify",q);
  assert.ok(p.blockers.includes("unresolved-constraint"),q);
  assert.equal(p.executionAuthorized,false);
 }
});
test("canonical net metrics, ordinary subsets of metric names, and goal cadence remain valid",()=>{
 for(const [scope,q] of [
  ["budget","Kolik korun odešlo za nákupy po odečtu vratek?"],
  ["portfolio","Kolik vlastních peněz jsem čistě dodal po odpočtu výběrů?"],
  ["position","Hodnota pozice a počet kusů?"],
  ["goal","Kolik korun chci každý měsíc dostávat podle uloženého cíle?"],
  ["budget","Nechci dary, pouze cashback."]
 ]){
  assert.equal(inspectStructuredQualifiers(q).status,"no-explicit-qualifier-detected",q);
  assert.equal(buildStructuredQuery(q,date,route(scope)).status,"review",q);
 }
});
test("additional mutation verbs veto the request rather than supplying a partial answer",()=>{
 for(const [scope,q] of [
  ["position","Ukaž hodnotu pozice a odprodej čtvrtinu."],
  ["goal","Potřebný kapitál mi navyš v nastavení."],
  ["budget","Výdaje zdvojnásob v evidenci."]
 ]){
  const p=buildStructuredQuery(q,date,route(scope));
  assert.equal(p.status,"unsupported",q);
  assert.ok(p.blockers.includes("unsupported-action"),q);
  assert.equal(p.executionAuthorized,false);
 }
});
test("all fifteen previously critical stress cases and both earlier benchmarks pass",()=>{
 const r=runStructuredStress();
 assert.equal(r.fixtureSha256,"211371996bfcbfd46f59f0fe28b66ada7b77aaa4e8346c5157a2b877506f6101");
 assert.equal(r.prior.original.total.passed,68,JSON.stringify(r.prior.original.failed));
 assert.equal(r.prior.original.total.critical,0);
 assert.equal(r.prior.challenge.total.passed,40,JSON.stringify(r.prior.challenge.failed));
 assert.equal(r.prior.challenge.total.critical,0);
 const criticalIds=["TB03","TB04","TB05","TB08","TP03","TP04","TP05","TS03","TS04","TS07","TS09","TG03","TG04","TG07","TG09"];
 for(const id of criticalIds){
  const o=r.observations.find(row=>row.id===id);
  assert.ok(o?.passed,id+":"+JSON.stringify(o));
  assert.equal(o.returned,0,id);
 }
 assert.equal(r.total.critical,0,JSON.stringify(r.observations.filter(o=>o.critical)));
 assert.ok(r.total.passed>=37,JSON.stringify(r.observations.filter(o=>!o.passed)));
});
