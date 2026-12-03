import test from "node:test";
import assert from "node:assert/strict";
import {buildSimulationAnalysis} from "../lib/shared/ai-simulation-evidence.ts";
import {simulationPresentation} from "../lib/shared/ai-simulation-presentation.ts";
import {parseChatHistory,AI_CHAT_HISTORY_SCHEMA} from "../lib/shared/ai-chat-history.ts";
const inputs={initialCzk:100000,monthlyContributionCzk:2000,years:10,annualReturnPct:0,annualInflationPct:0,annualContributionIncreasePct:0,withdrawalRatePct:3,targetMonthlyIncomeCzk:500};
const evidence=buildSimulationAnalysis(inputs).findings;
test("simulation chart and annual table come from deterministic engine, not model text",()=>{
 const view=simulationPresentation(inputs,evidence);
 assert.equal(view.points.length,11);
 assert.deepEqual(view.points[0],{year:0,nominalCzk:100000,realCzk:100000,paidInCzk:100000});
 assert.deepEqual(view.terminal,{year:10,nominalCzk:340000,realCzk:340000,paidInCzk:340000});
 assert.equal(view.monthlyWithdrawalRealCzk,850);
 assert.equal(view.firstGoalMonth,50);
 assert.deepEqual(simulationPresentation(inputs,[...evidence].reverse()),view);
});
test("unsafe scenarios or mismatched evidence cannot create a chart",()=>{
 for(const raw of [null,{...inputs,years:61},{...inputs,monthlyContributionCzk:2001}])assert.equal(simulationPresentation(raw,evidence),null);
 assert.equal(simulationPresentation(inputs,[evidence[0],evidence[0]]),null);
 assert.equal(simulationPresentation(inputs,[{...evidence[0],detail:"Fake"},evidence[1]]),null);
});
test("encrypted history format accepts original legacy turns and validates optional scenario snapshot",()=>{
 const turn={id:"turn-2",question:"Scénář?",topic:"simulation",model:"local:1",receivedAt:"2026-12-03T10:00:00.000Z",summary:"Model text is untrusted.",evidence};
 const wrap=t=>({schema:AI_CHAT_HISTORY_SCHEMA,threads:[{id:"chat-1",turns:[t]}]});
 assert.deepEqual(parseChatHistory(wrap(turn)),wrap(turn));
 assert.deepEqual(parseChatHistory(wrap({...turn,simulation:inputs})),wrap({...turn,simulation:inputs}));
 assert.equal(parseChatHistory(wrap({...turn,simulation:{...inputs,years:11}})),null);
 assert.equal(parseChatHistory(wrap({...turn,simulation:null})),null);
 const risk={...turn,topic:"risk",evidence:[{id:"concentration",title:"A",status:"observed",detail:"A"},{id:"freshness",title:"B",status:"observed",detail:"B"}]};
 assert.equal(parseChatHistory(wrap({...risk,simulation:inputs})),null);
});
