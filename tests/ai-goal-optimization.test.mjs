import test from "node:test";
import assert from "node:assert/strict";
import {buildGoalOptimization,parseGoalScenario,parseGoalScenarioDraft,emptyGoalScenarioDraft,GOAL_OPTIMIZATION_SCHEMA} from "../lib/shared/ai-goal-optimization.ts";
import {buildLocalQuestionHandoff,parseLocalAnalysis} from "../lib/shared/local-analysis.ts";
import {approvedModelHandoff,requestedGoalOptimization} from "../lib/server/model-approval.ts";
const asOf="2026-12-03",settings={birthDate:"2000-12-03",targetAge:36,targetMonthlyIncomeCzk:1000,withdrawalRatePct:4};
const scenario={initialCzk:60000,monthlyContributionCzk:1000,annualReturnPct:0,annualInflationPct:0,annualContributionIncreasePct:0};
test("120-month exact goal projection and minimum whole-CZK contribution",()=>{
 const r=buildGoalOptimization(asOf,settings,scenario);
 assert.deepEqual(parseLocalAnalysis(r,GOAL_OPTIMIZATION_SCHEMA),r);
 assert.match(r.findings[0].detail,/horizont 120 měsíců/);
 assert.match(r.findings[0].detail,/reálně 180\s000,00 Kč/);
 assert.match(r.findings[0].detail,/minus cíl -120\s000,00 Kč/);
 assert.match(r.findings[1].detail,/potřebný počáteční měsíční vklad 2\s000,00 Kč/);
 assert.match(r.findings[1].detail,/kapitál při tomto vkladu 300\s000,00 Kč/);
 assert.equal(r.findings[0].status,"attention");
 assert.ok(!JSON.stringify(r).includes(settings.birthDate));
 const funded=buildGoalOptimization(asOf,settings,{...scenario,initialCzk:300000});
 assert.match(funded.findings[1].detail,/potřebný počáteční měsíční vklad 0,00 Kč/);
});
test("real return, fractional month horizon, and contribution growth use the existing engine",()=>{
 const r=buildGoalOptimization(asOf,{...settings,birthDate:"2000-12-15",targetAge:27,targetMonthlyIncomeCzk:1000}, {...scenario,initialCzk:100000,monthlyContributionCzk:0,annualReturnPct:10,annualInflationPct:10});
 assert.match(r.findings[0].detail,/horizont 13 měsíců/);
 assert.match(r.findings[0].detail,/reálně 100\s000,00 Kč/);
 const growth=buildGoalOptimization(asOf,settings,{...scenario,annualContributionIncreasePct:10});
 assert.match(growth.findings[1].detail,/potřebný počáteční měsíční vklad 1\s255,00 Kč/);
});
test("blank, unsafe and extra assumptions rejected; missing and infeasible goals not invented",()=>{
 assert.equal(parseGoalScenarioDraft(emptyGoalScenarioDraft()),null);
 for(const patch of [{initialCzk:-1},{annualReturnPct:Infinity},{annualInflationPct:"3"},{targetAge:40},{monthlyContributionCzk:1.5}])assert.equal(parseGoalScenario({...scenario,...patch}),null);
 const missing=buildGoalOptimization(asOf,{...settings,birthDate:null},scenario);
 assert.ok(missing.findings.every(f=>f.status==="unavailable"));
 const extreme=buildGoalOptimization(asOf,{...settings,withdrawalRatePct:1e-30},scenario);
 assert.ok(extreme.findings.every(f=>f.status==="unavailable"));
 const impossible=buildGoalOptimization(asOf,{...settings,targetAge:27,targetMonthlyIncomeCzk:1e9},scenario);
 assert.equal(impossible.findings[1].status,"unavailable");
});
test("assumptions and fresh goal evidence are bound to canonical approval",()=>{
 const report=buildGoalOptimization(asOf,settings,scenario),h=buildLocalQuestionHandoff(report,"goal-optimization",asOf+"T10:00:00Z","Potřebný vklad?",undefined,undefined,undefined,undefined,scenario);
 const body={model:"local:1",confirmed:true,handoff:JSON.stringify(h,null,2)};
 assert.deepEqual(requestedGoalOptimization(body),{requested:true,scenario});
 assert.deepEqual(approvedModelHandoff(body,"local:1",report),h);
 assert.equal(buildLocalQuestionHandoff(report,"goal-optimization",h.receivedAt),null);
 assert.equal(approvedModelHandoff(body,"local:1",buildGoalOptimization(asOf,{...settings,targetMonthlyIncomeCzk:2000},scenario)),null);
 const bad={...body,handoff:JSON.stringify({...h,goalScenario:{...scenario,initialCzk:"60000"}},null,2)};
 assert.deepEqual(requestedGoalOptimization(bad),{requested:true,scenario:null});
 assert.equal(approvedModelHandoff(bad,"local:1",report),null);
});
