import test from "node:test";
import assert from "node:assert/strict";
import {parseAnalysisSteps,appendAnalysisStep,moveAnalysisStep,removeAnalysisStep,describeAnalysisPlan,openAnalysisStep,MAX_ANALYSIS_PLAN_STEPS} from "../lib/shared/ai-analysis-plan.ts";
const a={topic:"portfolio",question:"Jaká je hodnota portfolia?"},b={topic:"position",question:"Jak si vede konkrétní pozice?"},c={topic:"simulation",question:"Kolik budu mít za 25 let?"};
test("plan is explicit, bounded and ordered, never authorized",()=>{
 const steps=appendAnalysisStep(appendAnalysisStep(appendAnalysisStep([],a),b),c);
 assert.equal(steps.length,MAX_ANALYSIS_PLAN_STEPS);
 const plan=describeAnalysisPlan(steps);
 assert.equal(plan.requiresIndividualApproval,true);
 assert.equal(plan.executionAuthorized,false);
 assert.equal(plan.semanticVerified,false);
 assert.deepEqual(plan.steps.map(s=>s.prerequisite),[null,"ticker","simulation-inputs"]);
 assert.deepEqual(openAnalysisStep(steps,1),{...b,prerequisite:"ticker",requiresIndividualApproval:true,executionAuthorized:false});
 assert.throws(()=>appendAnalysisStep(steps,{topic:"goal",question:"Cíl?"}));
});
test("reject additional scope, untrusted arguments, duplicates and invalid questions",()=>{
 for(const bad of [[{...a,url:"/api/analyst/local"}],[{...b,ticker:"IREN"}],[{...c,simulation:{}}],[{...a,approved:true}],[{topic:"clarify",question:"Co dál?"}],[{topic:"unsupported",question:"Kup akcie."}],[{topic:"budget",question:"a\nb"}],[{topic:"budget",question:"x".repeat(301)}],[a,a],null,{}])assert.throws(()=>parseAnalysisSteps(bad));
 assert.throws(()=>openAnalysisStep([a],1));
 assert.throws(()=>moveAnalysisStep([a,b],0,-1));
 assert.throws(()=>moveAnalysisStep([a,b],0,2));
 assert.throws(()=>removeAnalysisStep([a],-1));
});
test("reordering, removal and opening do not mutate source or inherit inputs",()=>{
 const steps=[a,b,c];
 assert.deepEqual(moveAnalysisStep(steps,1,-1),[b,a,c]);
 assert.deepEqual(removeAnalysisStep(steps,1),[a,c]);
 assert.deepEqual(steps,[a,b,c]);
 const copy=parseAnalysisSteps(steps);assert.notEqual(copy[0],a);
 assert.deepEqual(openAnalysisStep([{topic:"goal-optimization",question:"Potřebný vklad?"}],0),{topic:"goal-optimization",question:"Potřebný vklad?",prerequisite:"goal-scenario",requiresIndividualApproval:true,executionAuthorized:false});
 assert.deepEqual(describeAnalysisPlan([]).steps,[]);
});
