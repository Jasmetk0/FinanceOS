import test from "node:test";
import assert from "node:assert/strict";
import {buildFinancialView,parseFinancialView} from "../lib/shared/ai-financial-view.ts";
import {buildBudgetAnalysis} from "../lib/shared/ai-budget-evidence.ts";
import {buildPortfolioAnalysis} from "../lib/shared/ai-portfolio-evidence.ts";
import {buildIncomeAnalysis} from "../lib/shared/ai-income-evidence.ts";
import {incomeYtdWindows} from "../lib/shared/income-ytd.ts";
import {parseChatHistory,AI_CHAT_HISTORY_SCHEMA} from "../lib/shared/ai-chat-history.ts";
function project(topic,read){
 let values={};const report=read(v=>{values=v;});
 return {report,view:buildFinancialView(topic,values,report.findings)};
}
test("budget presentation shares arithmetic and distinguishes zero from unavailable",()=>{
 const month={month:"2026-12",incomeCzk:100,giftsCzk:0,interestCzk:0,cashbackCzk:0,expensesCzk:110,netCzk:-10};
 const a=project("budget",c=>buildBudgetAnalysis([month],"2026-12",c));
 assert.deepEqual(a.view.values,{income:100,expenses:110,net:-10,rate:-10});
 assert.deepEqual(a.report,buildBudgetAnalysis([month],"2026-12"));
 assert.deepEqual(parseFinancialView(a.view,"budget",a.report.findings),a.view);
 const empty=project("budget",c=>buildBudgetAnalysis([],"2026-12",c));
 assert.ok(Object.values(empty.view.values).every(v=>v===null));
 assert.equal(parseFinancialView({...empty.view,values:{...empty.view.values,net:0}},"budget",empty.report.findings),null);
});
test("portfolio view withholds profit and return on incomplete capital evidence",()=>{
 const p={accountCount:1,accountsWithoutCapitalEvidence:0,staleValuationCount:0,unclassifiedFlowCount:0,currentValueCzk:1500,depositsCzk:1100,withdrawalsCzk:100,netContributedCzk:1000,externalRewardsCzk:50,performanceExternalCapitalCzk:1050,estimatedProfitCzk:450,simpleReturnPct:450/1050*100,performanceStatus:"complete"};
 const complete=project("portfolio",c=>buildPortfolioAnalysis(p,c));
 assert.equal(complete.view.values.profit,450);
 const partial=project("portfolio",c=>buildPortfolioAnalysis({...p,staleValuationCount:1},c));
 assert.equal(partial.view.values.value,1500);assert.equal(partial.view.values.profit,null);assert.equal(partial.view.values.rate,null);
 assert.equal(parseFinancialView({...partial.view,values:{...partial.view.values,profit:450}},"portfolio",partial.report.findings),null);
});
test("income view uses signed known totals, withholds unknown and keeps withholding separate",()=>{
 const asOf="2026-12-03",windows=incomeYtdWindows(asOf);
 const row=(bucket,knownCzk,knownCount=1,missingCount=0)=>({period:"current",month:"2026-02",bucket,provider:"PRIVATE_PROVIDER",knownCzk,knownCount,missingCount});
 const a=project("income",c=>buildIncomeAnalysis(asOf,{asOf,windows,rows:[row("dividend",0),row("interest",25,1,1),row("withholding",-7)],unassignedDates:[]},c));
 assert.deepEqual(a.view.values,{"div-current":0,"div-previous":null,"interest-current":25,"interest-previous":null,"tax-current":-7,"tax-previous":null});
 assert.ok(!JSON.stringify(a.view).includes("PRIVATE_PROVIDER"));
 assert.equal(parseFinancialView({...a.view,values:{...a.view.values,extra:1}},"income",a.report.findings),null);
});
test("history snapshot is optional, bounded and scope-specific",()=>{
 const a=project("budget",c=>buildBudgetAnalysis([{month:"2026-12",incomeCzk:100,giftsCzk:0,interestCzk:0,cashbackCzk:0,expensesCzk:50,netCzk:50}],"2026-12",c));
 const t={id:"turn-2",question:"Rozpočet?",topic:"budget",model:"local:1",receivedAt:"2026-12-03T10:00:00.000Z",summary:"Untrusted",evidence:a.report.findings,financialView:a.view};
 const wrap=turn=>({schema:AI_CHAT_HISTORY_SCHEMA,threads:[{id:"chat-1",turns:[turn]}]});
 assert.deepEqual(parseChatHistory(wrap(t)),wrap(t));
 assert.equal(parseChatHistory(wrap({...t,financialView:{...a.view,topic:"income"}})),null);
 assert.equal(parseChatHistory(wrap({...t,financialView:{...a.view,values:{...a.view.values,net:Infinity}}})),null);
});
