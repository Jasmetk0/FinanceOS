import {localOnly} from "@/lib/server/local-only";
import {getCashFlowData} from "@/lib/server/analytics";
import {parseLocalAnalysisPeriod} from "@/lib/shared/local-analysis-period";
import {buildCashFlowComparisonEvidence,parseCashFlowComparison} from "@/lib/shared/cash-flow-comparison";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const headers={"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"};
export async function GET(request:Request){
 const blocked=localOnly(request);
 if(blocked)return blocked;
 const period=parseLocalAnalysisPeriod(request.url);
 if(period===null)return Response.json({error:"Neplatné období porovnání."},{status:400,headers});
 try{
   const currentMonth=new Date().toISOString().slice(0,7);
   const {months}=getCashFlowData(period*2,{includeLabels:false,beforeMonth:currentMonth});
   const evidence=buildCashFlowComparisonEvidence(months.map(m=>({month:m.month,grossCzk:m.incomeCzk+m.giftsCzk+m.interestCzk+m.cashbackCzk,netCzk:m.netCzk})),currentMonth,period);
   parseCashFlowComparison(evidence,period);
   return Response.json(evidence,{headers});
 }catch{return Response.json({error:"Porovnání cash flow se nepodařilo sestavit."},{status:500,headers});}
}
