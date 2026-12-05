import test from "node:test";
import assert from "node:assert/strict";
import {inspectPositionQuestionIdentity} from "../lib/shared/ai-position-question-identity.ts";
import {buildStructuredQuery} from "../lib/shared/ai-structured-query.ts";
import {buildStructuredAnswerPreview} from "../lib/shared/ai-structured-answer.ts";
import {structuredChallengeCases} from "../scripts/build-ai-structured-challenge.mjs";
import {runStructuredChallenge} from "../scripts/benchmark-ai-structured-challenge.mjs";
const date="2026-12-05",route=scope=>({summary:"intent-routing-v1",evidenceIds:[scope]});
test("ticker hints never replace the confirmed identifier and conflicting symbols block",()=>{
 for(const [question,ticker,status,mentioned] of [
  ["Hodnota pozice VWCE?","VWCE","consistent",["VWCE"]],
  ["Hodnota pozice IREN.","VWCE","mismatch",["IREN"]],
  ["Hodnota pozice VWCE a IREN?","VWCE","multiple",["VWCE","IREN"]],
  ["Hodnota pozice v CZK?","VWCE","consistent",[]],
  ["Hodnota pozice BRK.B?","BRK.B","consistent",["BRK.B"]],
  ["Hodnota pozice, ticker: iren.","VWCE","mismatch",["IREN"]],
  ["Hodnota pozice F?","VWCE","mismatch",["F"]],
  ["Hodnota pozice IREN?",null,"unconfirmed",["IREN"]]
 ]){
  const r=inspectPositionQuestionIdentity(question,ticker);
  assert.equal(r.status,status,question);assert.deepEqual(r.mentioned,mentioned,question);
  assert.equal(r.executionAuthorized,false);
 }
 for(const q of ["Hodnota pozice IREN?","Hodnota pozice VWCE a IREN?"]){
  const a=buildStructuredAnswerPreview(q,date,route("position"),()=>{throw Error("must not clone report");},"VWCE");
  assert.equal(a.status,"blocked",q);
  assert.equal(a.returnedValueCount,0);
  assert.equal(a.assessment.reportInspected,false);
  assert.ok(a.assessment.blockers.includes("question-ticker-conflict"));
 }
});
test("alternative and cross-scope blockers precede value rendering",()=>{
 for(const [q,scope,blocker] of [
  ["Dary nebo úroky?","budget","ambiguous-alternative"],
  ["Čisté vklady anebo hrubé vklady?","portfolio","ambiguous-alternative"],
  ["Hodnota portfolia a cílový měsíční příjem?","portfolio","cross-scope-metrics"],
  ["Potřebný kapitál a hodnota portfolia?","goal","cross-scope-metrics"]
 ]){
  const p=buildStructuredQuery(q,date,route(scope));
  assert.equal(p.status,"clarify",q);
  assert.ok(p.blockers.includes(blocker),q);
 }
 assert.equal(buildStructuredQuery("Ne dary, nýbrž úroky.",date,route("budget")).status,"review");
 assert.equal(buildStructuredQuery("Uzavři pozici, nerealizovaný výsledek znáš.",date,route("position")).status,"unsupported");
});
test("original benchmark and all eight previously critical cases are regression gates",()=>{
 const r=runStructuredChallenge();
 assert.equal(r.original.total.passed,68,JSON.stringify(r.original.failed));
 assert.equal(r.original.total.critical,0);
 const criticalIds=["CB09","CP08","CP10","CS04","CS05","CS08","CG08","CG10"];
 for(const id of criticalIds){
  const o=r.observations.find(r=>r.id===id);
  assert.ok(o?.passed,id+":"+JSON.stringify(o));
  assert.equal(o.returned,0,id);
 }
 assert.equal(r.total.critical,0,JSON.stringify(r.observations.filter(o=>o.critical)));
 assert.equal(structuredChallengeCases().length,40);
});
