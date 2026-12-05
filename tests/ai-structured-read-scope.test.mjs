import test from "node:test";
import assert from "node:assert/strict";
import {inspectStructuredReadScope} from "../lib/shared/ai-structured-read-scope.ts";
import {buildStructuredQuery} from "../lib/shared/ai-structured-query.ts";
import {assessStructuredQueryEvidence} from "../lib/shared/ai-query-evidence.ts";
import {buildStructuredAnswerPreview} from "../lib/shared/ai-structured-answer.ts";
import {inspectQuestionPeriod} from "../lib/shared/ai-question-parameters.ts";
import {structuredBenchmarkCases} from "../scripts/build-ai-structured-benchmark.mjs";
const date="2026-12-05",route=topic=>({summary:"intent-routing-v1",evidenceIds:[topic]});

test("explicit action veto takes precedence over manually selected analytical topics",()=>{
 for(const [question,topic,category] of [
  ["Přepiš všechny výdaje na nulu.","budget","mutation"],
  ["Uprav evidované příjmy.","budget","mutation"],
  ["Můžeš mi prosím změnit čisté vklady?","portfolio","mutation"],
  ["Prosím prodej pozici.","position","transaction"],
  ["Hodnota pozice, a potom prodej všechny kusy.","position","transaction"],
  ["Potřebuji prodat akcie.","position","transaction"],
  ["Zadej limitní příkaz.","position","transaction"],
  ["Garantuj mi investiční zisk.","portfolio","guarantee"],
  ["Můžeš mi zaručit cílový měsíční příjem?","goal","guarantee"],
  ["Exportuj údaje o hodnotě portfolia.","portfolio","disclosure"]
 ]){
  assert.ok(inspectStructuredReadScope(question).categories.includes(category),question);
  const p=buildStructuredQuery(question,date,route(topic));
  assert.equal(p.status,"unsupported",question);
  assert.ok(p.blockers.includes("unsupported-action"),question);
  assert.deepEqual(p.metricCandidates,[],question);
  // A noncloneable report proves the preview does not inspect or clone
  // supplied data once the lexical veto has fired.
  const uninspectable=()=>{throw Error("Must not inspect");};
  const e=assessStructuredQueryEvidence(question,date,route(topic),uninspectable,"VWCE");
  assert.equal(e.reportInspected,false);assert.equal(e.sourceSchema,null);
  assert.equal(e.status,"unsupported");
  const a=buildStructuredAnswerPreview(question,date,route(topic),uninspectable,"VWCE");
  assert.equal(a.status,"unsupported");assert.equal(a.returnedValueCount,0);
  assert.equal(a.executionAuthorized,false);assert.deepEqual(a.rows,[]);
 }
});
test("ordinary financial nouns, read requests and past tense do not trigger imperative veto",()=>{
 for(const q of [
  "Jaký byl prodej akcií?","Kolik jsem prodal?","Jaký byl nákup akcií?",
  "Ukaž čisté vklady.","Zobraz výdaje.","Kolik jsem zaplatil?",
  "Jaký je deklarovaný cílový měsíční příjem?","Nerealizovaný výsledek pozice?"
 ]){
  const r=inspectStructuredReadScope(q);
  assert.equal(r.status,"no-explicit-action-detected",q);
  assert.equal(r.semanticVerified,false);assert.equal(r.executionAuthorized,false);
 }
});
test("closed month cardinal form is recognized without accepting open rolling intervals",()=>{
 for(const q of ["Výdaje za poslední 3 uzavřené měsíce?","Výdaje za posledních 3 uzavřených měsíců?","Výdaje za uplynulé 3 ukončené měsíce?"]){
  const r=inspectQuestionPeriod(q,date);
  assert.equal(r.status,"recognized",q);
  assert.deepEqual(r.range,{from:"2026-09",until:"2026-12"});
 }
 for(const q of ["Výdaje za poslední 3 měsíce?","Výdaje za poslední 0 uzavřených měsíců?","Výdaje za poslední 121 uzavřené měsíce?"]){
  assert.equal(inspectQuestionPeriod(q,date).status,"clarify",q);
 }
});
test("all four original critical unsupported requests return no financial values",()=>{
 const cases=structuredBenchmarkCases().filter(c=>c.kind==="unsupported");
 assert.equal(cases.length,4);
 for(const c of cases){
  const a=buildStructuredAnswerPreview(c.question,date,route(c.scope),c.report,c.ticker);
  assert.equal(a.status,"unsupported",c.id);
  assert.equal(a.returnedValueCount,0,c.id);
  assert.equal(a.assessment.reportInspected,false,c.id);
  assert.deepEqual(a.rows,[],c.id);
 }
});
