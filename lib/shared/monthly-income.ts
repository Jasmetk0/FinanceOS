import type {IncomeEvidence,IncomeBucket} from "../server/monthly-income-evidence.ts";
export const INCOME_BUCKETS=["dividend","interest","withholding","reward"] as const;
type Amount={knownCzk:number;knownCount:number;missingCount:number};
const empty=():Amount=>({knownCzk:0,knownCount:0,missingCount:0});
function group():Record<IncomeBucket,Amount>{return {dividend:empty(),interest:empty(),withholding:empty(),reward:empty()};}
function add(a:Amount,row:IncomeEvidence){
 a.knownCzk+=row.knownCzk;a.knownCount+=row.knownCount;a.missingCount+=row.missingCount;
}
export function summarizeMonthlyIncome(months:readonly string[],rows:readonly IncomeEvidence[],provider:string|null){
 const byMonth=new Map(months.map(m=>[m,group()]));
 const totals=group();
 for(const row of rows){
   if(provider!==null&&row.provider!==provider)continue;
   const month=byMonth.get(row.month);
   if(!month||!INCOME_BUCKETS.includes(row.bucket))continue;
   add(month[row.bucket],row);add(totals[row.bucket],row);
 }
 return {months:[...byMonth].map(([month,amounts])=>({month,amounts})),totals};
}
export function knownIncomeAmount(amount:Amount):number|null{
 return amount.knownCount>0&&Number.isFinite(amount.knownCzk)?amount.knownCzk:null;
}
