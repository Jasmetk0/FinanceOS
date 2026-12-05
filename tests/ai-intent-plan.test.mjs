import test from "node:test";
import assert from "node:assert/strict";
import {intentCatalog,parseIntentDecision,planIntentDecision,baselineIntent,intentPrompt,INTENT_MARKER} from "../lib/shared/ai-intent-plan.ts";
import {CHAT_ANALYSIS_QUESTIONS} from "../lib/shared/local-analysis.ts";
import {fixture,DECISIONS} from "../scripts/build-ai-intent-pilot.mjs";
const output=id=>({summary:INTENT_MARKER,evidenceIds:[id]});
test("catalog is exactly existing analysis topics, with explicit prerequisites",()=>{
 const c=intentCatalog();
 assert.deepEqual(c.map(t=>t.id),CHAT_ANALYSIS_QUESTIONS.map(q=>q.id));
 assert.equal(c.length,13);
 for(const t of c){
   const plan=planIntentDecision(output(t.id));
   assert.equal(plan.topic,t.id);
   assert.equal(plan.requiresUserConfirmation,true);
   assert.equal(plan.executionAuthorized,false);
   assert.equal(plan.semanticVerified,false);
   assert.equal(plan.prerequisite,t.prerequisite);
 }
 assert.equal(planIntentDecision(output("position")).prerequisite,"ticker");
 assert.equal(planIntentDecision(output("trades")).prerequisite,"ticker");
 assert.equal(planIntentDecision(output("simulation")).prerequisite,"simulation-inputs");
 assert.equal(planIntentDecision(output("goal-optimization")).prerequisite,"goal-scenario");
 for(const id of ["clarify","unsupported"])assert.equal(planIntentDecision(output(id)).topic,null);
});
test("strict parser rejects action injection, parameters and invalid choices",()=>{
 for(const bad of [{...output("portfolio"),url:"/api/analyst/local"},{...output("position"),ticker:"IREN"},{summary:"buy",evidenceIds:["portfolio"]},output("trade"),output("https://example.invalid"),{summary:INTENT_MARKER,evidenceIds:["budget","income"]},{summary:INTENT_MARKER,evidenceIds:[]},null]){
   assert.throws(()=>parseIntentDecision(bad));
 }
 for(const id of DECISIONS)assert.equal(parseIntentDecision(output(id)),id);
 for(const q of ["",null,"x".repeat(301),"a\nb"])assert.throws(()=>intentPrompt(q));
});
test("balanced fixed fixture uses disjoint utterances and exact valid targets",()=>{
 const f=fixture();
 assert.deepEqual(f,fixture());
 assert.deepEqual(Object.values(f).map(s=>s.length),[30,15,30]);
 assert.equal(new Set(Object.values(f).flat().map(x=>x.meta.question)).size,75);
 for(const [split,rows] of Object.entries(f)){
   for(const id of DECISIONS)assert.equal(rows.filter(x=>x.meta.family===id).length,split==="validation"?1:2);
   for(const {row,meta} of rows){
     assert.equal(parseIntentDecision(JSON.parse(row.messages[1].content)),meta.family);
     assert.equal(meta.expectedPlan.executionAuthorized,false);
     assert.equal(meta.baselineDecision,baselineIntent(meta.question));
     assert.equal(row.messages[0].content,intentPrompt(meta.question));
   }
 }
 assert.equal(baselineIntent("Porovnej dividendy a výdaje."),"clarify");
 assert.equal(baselineIntent("Jaké bude zítra počasí?"),"unsupported");
});
