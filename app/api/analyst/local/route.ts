import {localOnly} from "@/lib/server/local-only";
import {getDashboardData,getPerformanceData,getCashFlowData} from "@/lib/server/analytics";
import {analyzeLocalEvidence} from "@/lib/shared/local-analysis";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const headers={"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"};
export async function GET(request:Request){
 const blocked=localOnly(request);
 if(blocked)return blocked;
 try{
   const dashboard=getDashboardData({includePortfolioSeries:false,includeRecentTransactions:false});
   const performance=getPerformanceData();
   const cashFlow=getCashFlowData(3,{includeLabels:false});
   return Response.json(analyzeLocalEvidence({
     holdingValuesCzk:dashboard.holdings.map(h=>h.valueCzk),
     accountCount:dashboard.accounts.length,
     staleAccountCount:dashboard.accounts.filter(a=>a.dataFreshness.status==="stale"||a.dataFreshness.status==="unknown").length,
     unreconciledAccountCount:dashboard.accounts.filter(a=>a.reconciliationStatus==="warning"&&Math.abs(a.reconciliationDifferenceCzk)>0.01).length,
     unclassifiedFlowCount:performance.totals.unclassifiedFlowCount,
     performanceAccountCount:performance.accounts.length,
     performanceStaleCount:performance.accounts.filter(a=>!a.valueIsCurrent).length,
     recentMonths:cashFlow.months,
   }),{headers});
 }catch{return Response.json({error:"Lokální analýzu se nepodařilo sestavit."},{status:500,headers});}
}
