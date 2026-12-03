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
export function readBudgetAnalysis(){
 const cashFlow=getCashFlowData(3,{includeLabels:false});
 return buildBudgetAnalysis(cashFlow.months,new Date().toISOString().slice(0,7));
}

/** Only existing investment performance aggregates are projected. */
export function readPortfolioAnalysis(){
 const {accounts,totals}=getPerformanceData();
 return buildPortfolioAnalysis({...totals,accountCount:accounts.length,accountsWithoutCapitalEvidence:accounts.filter(a=>a.currentValueCzk>0&&a.externalFlowCount===0).length});
}
