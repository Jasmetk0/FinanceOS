import {buildGoalOptimization,type GoalScenario} from "@/lib/shared/ai-goal-optimization";
import {getAgeGoalSettings} from "@/lib/server/age-goal";
import {buildGoalAnalysis} from "@/lib/shared/ai-goal-evidence";
import {readHistoryEvidence} from "@/lib/server/ai-history-data";
import {readSelectedTradeEvidence} from "@/lib/server/ai-trade-data";
import {readPositionEvidence} from "@/lib/server/ai-position-data";
import {buildFinancialView,type FinancialValues,type FinancialViewTopic} from "@/lib/shared/ai-financial-view";
import {buildIncomeAnalysis} from "@/lib/shared/ai-income-evidence";
import {incomeYtdWindows} from "@/lib/shared/income-ytd";
import {readIncomeWindowEvidence} from "@/lib/server/monthly-income-evidence";
import {getDb} from "@/lib/server/db";
import {buildPortfolioAnalysis} from "@/lib/shared/ai-portfolio-evidence";
import {buildBudgetAnalysis} from "@/lib/shared/ai-budget-evidence";
import {getDashboardData,getPerformanceData,getCashFlowData} from "@/lib/server/analytics";
import {analyzeLocalEvidence} from "@/lib/shared/local-analysis";
import type {LocalAnalysisPeriod} from "@/lib/shared/local-analysis-period";
export function readLocalAnalysis(period:LocalAnalysisPeriod=3){
   const dashboard=getDashboardData({includePortfolioSeries:false,includeRecentTransactions:false});
   const performance=getPerformanceData();
   const cashFlow=getCashFlowData(period,{includeLabels:false});
   return analyzeLocalEvidence({
     holdingValuesCzk:dashboard.holdings.map(h=>h.valueCzk),
     accountCount:dashboard.accounts.length,
     staleAccountCount:dashboard.accounts.filter(a=>a.dataFreshness.status==="stale"||a.dataFreshness.status==="unknown").length,
     unreconciledAccountCount:dashboard.accounts.filter(a=>a.reconciliationStatus==="warning"&&Math.abs(a.reconciliationDifferenceCzk)>0.01).length,
     unclassifiedFlowCount:performance.totals.unclassifiedFlowCount,
     performanceAccountCount:performance.accounts.length,
     performanceStaleCount:performance.accounts.filter(a=>!a.valueIsCurrent).length,
     recentMonths:cashFlow.months,
   },period);
}

/** Budget-only evidence: no dashboard, holdings, performance or label queries. */
export function readBudgetAnalysis(collect?:(values:FinancialValues)=>void){
 const cashFlow=getCashFlowData(3,{includeLabels:false});
 return buildBudgetAnalysis(cashFlow.months,new Date().toISOString().slice(0,7),collect);
}

/** Only existing investment performance aggregates are projected. */
export function readPortfolioAnalysis(collect?:(values:FinancialValues)=>void){
 const {accounts,totals}=getPerformanceData();
 return buildPortfolioAnalysis({...totals,accountCount:accounts.length,accountsWithoutCapitalEvidence:accounts.filter(a=>a.currentValueCzk>0&&a.externalFlowCount===0).length},collect);
}

/** One grouped SQLite read over aligned YTD windows. No provider labels leave this projector. */
export function readIncomeAnalysis(collect?:(values:FinancialValues)=>void){
 const asOf=new Date().toISOString().slice(0,10);
 const windows=incomeYtdWindows(asOf);
 return buildIncomeAnalysis(asOf,{asOf,windows,...readIncomeWindowEvidence(getDb(),windows)},collect);
}

/** One existing aggregate read for report and numeric display. No extra ledger queries. */
export function readFinancialView(topic:FinancialViewTopic){
 let values:FinancialValues={};
 const collect=(v:FinancialValues)=>{values=v;};
 const report=topic==="budget"?readBudgetAnalysis(collect):topic==="portfolio"?readPortfolioAnalysis(collect):readIncomeAnalysis(collect);
 return {report,view:buildFinancialView(topic,values,report.findings)};
}

export function readPositionAnalysis(symbol:string){return readPositionEvidence(getDb(),symbol);}

export function readTradeAnalysis(symbol:string){return readSelectedTradeEvidence(getDb(),symbol,new Date().toISOString().slice(0,7));}

export function readHistoryAnalysis(){return readHistoryEvidence(getDb(),new Date().toISOString().slice(0,10));}

export function readGoalAnalysis(){return buildGoalAnalysis(new Date().toISOString().slice(0,10),getAgeGoalSettings());}

export function readGoalOptimization(scenario:GoalScenario){return buildGoalOptimization(new Date().toISOString().slice(0,10),getAgeGoalSettings(),scenario);}
