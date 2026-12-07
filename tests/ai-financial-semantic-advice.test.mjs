import test from "node:test";
import assert from "node:assert/strict";
import {inspectFinancialSemanticAdviceEligibility,buildFinancialSemanticAdvice} from "../lib/shared/ai-financial-semantic-advice.ts";
import {createResearchSemanticAdvisorySession} from "../scripts/research-ai-semantic-advisory-session.mjs";
import {structuredBenchmarkCases} from "../scripts/build-ai-structured-benchmark.mjs";
const date="2026-12-05";
const unclear="Mám na mysli to číslo.";
test("an unresolved standalone question can receive only an allowlisted canonical clarification",()=>{
 assert.equal(inspectFinancialSemanticAdviceEligibility(unclear,date).eligible,true);
 const advice=buildFinancialSemanticAdvice(unclear,date,null,"portfolio-value");
 assert.equal(advice.status,"suggestion");
 assert.equal(advice.candidate,"portfolio-value");
 assert.equal(advice.text,"Máš na mysli tento údaj: evidovaná hodnota portfolia? Pokud ano, polož prosím novou úplnou otázku.");
 assert.equal(advice.requiresNewUserQuestion,true);
 assert.equal(advice.executionAuthorized,false);
 assert.equal(advice.financialDataRead,false);
 assert.equal(advice.semanticVerified,false);
 for(const invalid of ["abstain","goal-capital-progress","__proto__","constructor","<script>",{candidate:"portfolio-value"},null]){
   const r=buildFinancialSemanticAdvice(unclear,date,null,invalid);
   assert.equal(r.status,"abstain");assert.equal(r.text,null);assert.equal(r.candidate,null);
 }
});
test("deterministic plans and protected language cannot be replaced by a model proposal",()=>{
 for(const question of ["Hodnota portfolia?","Výdaje za poslední 3 uzavřené měsíce?","A čisté vklady?","Hodnota portfolia? Výdaje?","Prodej VWCE.","Potřebný kapitál nebo hodnota portfolia?","Mám na mysli to číslo v EUR.","Mám na mysli to číslo za minulý měsíc.","Mám na mysli to číslo bez darů.","Mám na mysli to číslo zaokrouhlené na tisíce Kč."]){
   const r=buildFinancialSemanticAdvice(question,date,null,"portfolio-value");
   assert.equal(r.status,"suppressed",question);assert.equal(r.candidate,null);assert.equal(r.text,null);
 }
});
test("research advisory method never modifies deterministic revision, anchor or evidence handling",()=>{
 const s=createResearchSemanticAdvisorySession(),report=structuredBenchmarkCases().find(c=>c.id==="P01").report;
 const q="Hodnota portfolia?",initial=s.snapshot();
 const suppressed=s.suggest(q,date);
 assert.equal(suppressed.advisoryModelConsulted,false);
 assert.equal(suppressed.advice.status,"suppressed");
 assert.deepEqual(s.snapshot(),initial);
 const answered=s.submit(q,date,initial.revision,{mode:"single",reports:{portfolio:report},confirmations:{scope:"portfolio"}});
 assert.equal(answered.answer.sections[0].rows[0].value,"31500");
 const saved=s.snapshot();
 const follow=s.suggest("A čisté vklady?",date);
 assert.equal(follow.advice.status,"suppressed");assert.equal(follow.advisoryModelConsulted,false);
 assert.deepEqual(s.snapshot(),saved);
 const advisory=s.suggest(unclear,date);
 assert.equal(advisory.revision,saved.revision);
 assert.equal(advisory.modelUnavailable,false);
 assert.equal(advisory.advisoryModelConsulted,true);
 assert.ok(["suggestion","abstain"].includes(advisory.advice.status));
 assert.equal(advisory.modelControlsSession,false);
 assert.deepEqual(s.snapshot(),saved);
 // Even a model suggestion cannot turn an unresolved question into a
 // data-reading turn. A new complete question is necessary.
 const poison=new Proxy({}, {get(){throw Error("unexpected report access")},getOwnPropertyDescriptor(){throw Error("unexpected report inspection")}});
 const refused=s.submit(unclear,date,saved.revision,poison);
 assert.equal(refused.status,"clarify");
 assert.equal(refused.answer.returnedValueCount,0);
 assert.equal(refused.state.anchor,null);
 const stale=s.submit(q,date,saved.revision,poison);
 assert.equal(stale.reason,"session-revision-conflict");assert.equal(stale.answer,null);
});
