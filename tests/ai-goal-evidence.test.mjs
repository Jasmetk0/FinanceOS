import test from "node:test";
import assert from "node:assert/strict";
import {buildGoalAnalysis,GOAL_ANALYSIS_SCHEMA} from "../lib/shared/ai-goal-evidence.ts";
import {buildLocalQuestionHandoff,parseLocalAnalysis} from "../lib/shared/local-analysis.ts";
import {approvedModelHandoff,requestsGoalAnalysis} from "../lib/server/model-approval.ts";
const asOf="2026-12-03",settings={birthDate:"2000-12-15",targetAge:40,targetMonthlyIncomeCzk:50000,withdrawalRatePct:3};
test("stored declared goal computes calendar horizon and required real capital without exact birth date",()=>{
 const r=buildGoalAnalysis(asOf,settings);
 assert.deepEqual(parseLocalAnalysis(r,GOAL_ANALYSIS_SCHEMA),r);
 assert.match(r.findings[0].detail,/25 let/);
 assert.match(r.findings[0].detail,/169 měsíců/);
 assert.match(r.findings[1].detail,/20\s000\s000,00 Kč/);
 assert.ok(r.findings.every(f=>f.status==="observed"));
 assert.ok(!JSON.stringify(r).includes(settings.birthDate));
});
test("missing, elapsed, leap-day and unsafe goals are not silently replaced by defaults",()=>{
 const none=buildGoalAnalysis(asOf,{birthDate:null,targetAge:null,targetMonthlyIncomeCzk:null,withdrawalRatePct:null});
 assert.ok(none.findings.every(f=>f.status==="unavailable"));
 const elapsed=buildGoalAnalysis(asOf,{...settings,targetAge:25,targetMonthlyIncomeCzk:0});
 assert.equal(elapsed.findings[0].status,"attention");
 assert.match(elapsed.findings[0].detail,/již nastal/);
 assert.equal(elapsed.findings[1].status,"attention");
 const leap=buildGoalAnalysis("2027-02-28",{...settings,birthDate:"2000-02-29",targetAge:28});
 assert.match(leap.findings[0].detail,/27 let/);
 assert.match(leap.findings[0].detail,/13 měsíců/);
 for(const patch of [{withdrawalRatePct:0},{withdrawalRatePct:1e-20},{targetMonthlyIncomeCzk:Infinity}]){
   assert.notEqual(buildGoalAnalysis(asOf,{...settings,...patch}).findings[1].status,"observed");
 }
});
test("goal scope is consent-bound and changed settings invalidate old handoff",()=>{
 const report=buildGoalAnalysis(asOf,settings),h=buildLocalQuestionHandoff(report,"goal",asOf+"T10:00:00Z","Jaký kapitál potřebuji?");
 const body={model:"local:1",confirmed:true,handoff:JSON.stringify(h,null,2)};
 assert.equal(requestsGoalAnalysis(body),true);
 assert.deepEqual(approvedModelHandoff(body,"local:1",report),h);
 assert.equal(buildLocalQuestionHandoff(report,"simulation",h.receivedAt),null);
 assert.equal(approvedModelHandoff(body,"local:1",buildGoalAnalysis(asOf,{...settings,targetMonthlyIncomeCzk:60000})),null);
 assert.ok(!body.handoff.includes(settings.birthDate));
});
