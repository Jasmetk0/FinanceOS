import test from "node:test";
import assert from "node:assert/strict";
import {assessStructuredQueryEvidence,inspectRecordedBudgetMonths} from "../lib/shared/ai-query-evidence.ts";
import {buildBudgetAnalysis} from "../lib/shared/ai-budget-evidence.ts";
import {buildPositionAnalysis} from "../lib/shared/ai-position-evidence.ts";
import {buildGoalAnalysis} from "../lib/shared/ai-goal-evidence.ts";
import {buildPortfolioAnalysis} from "../lib/shared/ai-portfolio-evidence.ts";

const date="2026-12-05",route=id=>({summary:"intent-routing-v1",evidenceIds:[id]});
const assess=(question,id,report,ticker=null)=>assessStructuredQueryEvidence(question,date,route(id),report,ticker);
const budget=months=>buildBudgetAnalysis(months.map(month=>({month,incomeCzk:10000,giftsCzk:0,interestCzk:0,cashbackCzk:0,expensesCzk:7000,netCzk:3000})),"2026-12");
const position=(symbol="AAPL",quantity=null,value=0,pnl=-42)=>buildPositionAnalysis(symbol,{assetCount:1,holdingCount:1,quantityCount:quantity===null?0:1,quantity,valueCount:value===null?0:1,valueCzk:value,pnlCount:pnl===null?0:1,pnlCzk:pnl});
const portfolio=()=>buildPortfolioAnalysis({accountCount:1,accountsWithoutCapitalEvidence:0,staleValuationCount:1,unclassifiedFlowCount:0,currentValueCzk:12000,depositsCzk:10000,withdrawalsCzk:0,netContributedCzk:10000,externalRewardsCzk:0,performanceExternalCapitalCzk:10000,estimatedProfitCzk:2000,simpleReturnPct:20,performanceStatus:"partial"});

test("exact recorded historical month range resolves only the period blocker",()=>{
 const r=assess("Celkové příjmy a výdaje za říjen 2026 v Kč?","budget",budget(["2026-10"]));
 assert.equal(r.status,"evidence-review");
 assert.equal(r.period.state,"exact-recorded-months");
 assert.deepEqual(r.period.recordedRange,{from:"2026-10",until:"2026-11"});
 assert.equal(r.period.completeCoverageVerified,false);
 assert.equal(r.completeCoverageVerified,false);
 assert.deepEqual(r.planBlockers,[]);
 assert.deepEqual(r.blockers,[]);
 assert.deepEqual(r.metrics.map(m=>[m.id,m.availability]),[["budget-gross","available"],["budget-expenses","available"]]);
 assert.ok(r.metrics.every(m=>!Object.hasOwn(m,"value")));
 assert.equal(r.valuesReturned,false);
 assert.equal(r.sourceAuthenticityVerified,false);
 assert.equal(r.executionAuthorized,false);
 assert.equal(r.requiresUserConfirmation,true);
});
test("gaps, wider ranges, current months and unknown metadata do not satisfy request",()=>{
 const q="Výdaje za posledních 3 uzavřených měsíců?";
 for(const [question,months,state] of [
   [q,["2026-09","2026-11"],"gapped-months"],
   ["Výdaje za říjen 2026?",["2026-09","2026-10","2026-11"],"different-range"],
   ["Výdaje za prosinec 2026?",["2026-12"],"current-or-future-month"],
   [q,[],"unknown-coverage"]
 ]){
   const r=assess(question,"budget",budget(months));
   assert.equal(r.period.state,state,question);
   assert.ok(r.planBlockers.includes("period-unverified"));
   assert.ok(r.blockers.includes("period-not-verified"));
   assert.equal(r.status,"blocked");
 }
 const report=budget(["2026-10","2026-11"]);
 const bad=structuredClone(report);bad.findings[0].detail=bad.findings[0].detail.replace("Poslední 2","Poslední 3");
 assert.equal(inspectRecordedBudgetMonths(bad).range,null);
 const reverse=structuredClone(report);reverse.findings[0].detail=reverse.findings[0].detail.replace("2026-10, 2026-11","2026-11, 2026-10");
 assert.equal(inspectRecordedBudgetMonths(reverse).range,null);
});
test("position evidence requires explicit exact ticker, not a symbol from question text",()=>{
 const q="Hodnota pozice AAPL?";
 const no=assess(q,"position",position());
 assert.equal(no.tickerState,"unconfirmed");
 assert.equal(no.reportInspected,false);
 assert.equal(no.metrics[0].availability,"unknown");
 assert.ok(no.blockers.includes("ticker-unconfirmed"));
 const wrong=assess(q,"position",position("MSFT"),"AAPL");
 assert.equal(wrong.tickerState,"mismatch");
 assert.equal(wrong.reportInspected,false);
 assert.equal(wrong.metrics[0].availability,"unknown");
 const match=assess(q,"position",position(),"AAPL");
 assert.equal(match.tickerState,"matched");
 assert.equal(match.metrics[0].availability,"available"); // zero is a value, not missing
 assert.equal(match.metrics[0].findingStatus,"attention");
 assert.equal(match.status,"evidence-review");
 assert.equal(match.executionAuthorized,false);
 const missing=assess("Počet kusů?","position",position(),"AAPL");
 assert.equal(missing.metrics[0].availability,"unavailable");
 assert.ok(missing.blockers.includes("metric-unavailable"));
});
test("withheld portfolio result and declared goal availability remain distinct",()=>{
 const r=assess("Hodnota portfolia a investiční zisk?","portfolio",portfolio());
 assert.deepEqual(r.metrics.map(m=>[m.id,m.availability,m.findingStatus]),[["portfolio-value","available","attention"],["portfolio-profit","unavailable","unavailable"]]);
 assert.equal(r.status,"blocked");
 const goal=buildGoalAnalysis(date,{birthDate:null,targetAge:50,targetMonthlyIncomeCzk:10000,withdrawalRatePct:null});
 const g=assess("Cílový měsíční příjem a potřebný kapitál?","goal",goal);
 assert.deepEqual(g.metrics.map(m=>[m.id,m.availability,m.origin]),[["goal-income","available","declared"],["goal-capital","unavailable","calculated"]]);
 assert.equal(g.status,"blocked");
 const unknown=structuredClone(goal);
 unknown.findings[1].detail="Jiný text bez známých popisků.";
 assert.equal(assess("Potřebný kapitál?","goal",unknown).metrics[0].availability,"unknown");
});
test("routing abstention, missing report, schema mismatch and parameter ambiguity stay blocked",()=>{
 assert.throws(()=>assess("Výdaje?","budget",position()));
 const missing=assess("Výdaje?","budget",null);
 assert.ok(missing.blockers.includes("report-missing"));
 assert.equal(missing.metrics[0].availability,"unknown");
 for(const decision of ["clarify","unsupported"]){
   const a=assess("Výdaje?",decision,{arbitrary:true});
   assert.equal(a.status,decision);assert.equal(a.reportInspected,false);assert.deepEqual(a.metrics,[]);
 }
 const h=assess("Historický vývoj?","history",{arbitrary:true});
 assert.ok(h.blockers.includes("catalog-unsupported"));
 assert.equal(h.reportInspected,false);
 const u=assess("Výdaje v EUR?","budget",budget(["2026-10"]));
 assert.equal(u.status,"clarify");assert.ok(u.planBlockers.includes("unresolved-unit"));
 const p=assess("Hodnota portfolia za říjen 2026?","portfolio",portfolio());
 assert.equal(p.period.state,"unknown-coverage");
 assert.ok(p.blockers.includes("period-not-verified"));
});
