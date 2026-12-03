import test from "node:test";
import assert from "node:assert/strict";
import {buildPortfolioAnalysis} from "../lib/shared/ai-portfolio-evidence.ts";
import {buildLocalQuestionHandoff,parseLocalAnalysis} from "../lib/shared/local-analysis.ts";
import {approvedModelHandoff,requestsPortfolioAnalysis,requestsBudgetAnalysis} from "../lib/server/model-approval.ts";
const input={accountCount:2,accountsWithoutCapitalEvidence:0,staleValuationCount:0,unclassifiedFlowCount:0,currentValueCzk:1500,depositsCzk:1100,withdrawalsCzk:100,netContributedCzk:1000,externalRewardsCzk:50,performanceExternalCapitalCzk:1050,estimatedProfitCzk:450,simpleReturnPct:450/1050*100,performanceStatus:"complete"};
test("portfolio separates external rewards from investment profit and net contributions",()=>{
 const report=buildPortfolioAnalysis(input);
 assert.deepEqual(parseLocalAnalysis(report,report.schema),report);
 assert.throws(()=>parseLocalAnalysis(report));
 assert.match(report.findings[0].detail,/Čisté vklady: 1\s000,00 Kč/);
 assert.match(report.findings[0].detail,/Externí odměny: 50,00 Kč/);
 assert.match(report.findings[1].detail,/450,00 Kč/);
 assert.match(report.findings[1].detail,/42,86 %/);
 assert.ok(report.findings.every(f=>f.status==="observed"));
});
test("partial evidence withholds returns and empty or invalid evidence never becomes zero",()=>{
 for(const patch of [{accountsWithoutCapitalEvidence:1},{staleValuationCount:1},{unclassifiedFlowCount:1},{performanceStatus:"partial"}]){
   const f=buildPortfolioAnalysis({...input,...patch}).findings;
   assert.equal(f[0].status,"attention");assert.equal(f[1].status,"unavailable");assert.doesNotMatch(f[1].detail,/450/);
 }
 for(const patch of [{accountCount:0},{netContributedCzk:999},{currentValueCzk:NaN},{accountCount:-1},{depositsCzk:Infinity}]){
   assert.ok(buildPortfolioAnalysis({...input,...patch}).findings.every(f=>f.status==="unavailable"));
 }
 assert.equal(buildPortfolioAnalysis({...input,estimatedProfitCzk:0}).findings[1].status,"unavailable");
 const zero=buildPortfolioAnalysis({...input,currentValueCzk:1050,estimatedProfitCzk:0,simpleReturnPct:0});
 assert.equal(zero.findings[1].status,"observed");assert.match(zero.findings[1].detail,/0,00 Kč/);
});
test("portfolio scope and exact current evidence are bound to approval",()=>{
 const report=buildPortfolioAnalysis(input);
 const handoff=buildLocalQuestionHandoff(report,"portfolio","2026-12-01T10:00:00Z","Jaký je výnos?");
 const payload={model:"local:1",confirmed:true,handoff:JSON.stringify(handoff,null,2)};
 assert.equal(requestsPortfolioAnalysis(payload),true);assert.equal(requestsBudgetAnalysis(payload),false);
 assert.deepEqual(approvedModelHandoff(payload,"local:1",report),handoff);
 assert.equal(approvedModelHandoff(payload,"local:1",buildPortfolioAnalysis({...input,staleValuationCount:1})),null);
 assert.equal(buildLocalQuestionHandoff(report,"budget","2026-12-01T10:00:00Z"),null);
 assert.equal(approvedModelHandoff({...payload,handoff:JSON.stringify({...handoff,reportSchema:"financeos-budget-analysis-v1"},null,2)},"local:1",report),null);
});
