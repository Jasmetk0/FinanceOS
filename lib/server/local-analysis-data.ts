import {getDashboardData,getPerformanceData,getCashFlowData} from "@/lib/server/analytics";
import {analyzeLocalEvidence} from "@/lib/shared/local-analysis";
export function readLocalAnalysis(){
   const dashboard=getDashboardData({includePortfolioSeries:false,includeRecentTransactions:false});
   const performance=getPerformanceData();
   const cashFlow=getCashFlowData(3,{includeLabels:false});
   return analyzeLocalEvidence({
     holdingValuesCzk:dashboard.holdings.map(h=>h.valueCzk),
     accountCount:dashboard.accounts.length,
     staleAccountCount:dashboard.accounts.filter(a=>a.dataFreshness.status==="stale"||a.dataFreshness.status==="unknown").length,
     unreconciledAccountCount:dashboard.accounts.filter(a=>a.reconciliationStatus==="warning"&&Math.abs(a.reconciliationDifferenceCzk)>0.01).length,
     unclassifiedFlowCount:performance.totals.unclassifiedFlowCount,
     performanceAccountCount:performance.accounts.length,
     performanceStaleCount:performance.accounts.filter(a=>!a.valueIsCurrent).length,
     recentMonths:cashFlow.months,
   });
}
