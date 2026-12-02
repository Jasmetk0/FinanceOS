import type {IncomeWindow,WindowIncomeEvidence,UnassignedIncomeDate} from "../server/monthly-income-evidence.ts";
import {knownIncomeAmount} from "./monthly-income.ts";
import {validCalendarDate} from "./time-machine.ts";
export function incomeYtdWindows(asOf:string):[IncomeWindow,IncomeWindow]{
 if(!validCalendarDate(asOf)||asOf<"1901-01-01")throw new RangeError("Invalid income comparison date");
 const year=Number(asOf.slice(0,4)),prior=String(year-1).padStart(4,"0");
 const previousCandidate=prior+asOf.slice(4);
 // The sole possible invalid same-month/day is Feb 29 in a non-leap year.
 const previousThrough=validCalendarDate(previousCandidate)?previousCandidate:prior+"-02-28";
 return [{period:"previous",from:prior+"-01-01",through:previousThrough},{period:"current",from:asOf.slice(0,4)+"-01-01",through:asOf}];
}
export function compareIncomeYtd(rows:readonly WindowIncomeEvidence[],provider:string|null,unassignedDates:readonly UnassignedIncomeDate[]=[]){
 return (["dividend","interest"] as const).map(bucket=>{
   const collect=(period:IncomeWindow["period"])=>{
     const selected=rows.filter(r=>r.period===period&&r.bucket===bucket&&(provider===null||r.provider===provider));
     const amounts=selected.reduce((a,r)=>({knownCzk:a.knownCzk+r.knownCzk,knownCount:a.knownCount+r.knownCount,missingCount:a.missingCount+r.missingCount}),{knownCzk:0,knownCount:0,missingCount:0});
     return {...amounts,valueCzk:knownIncomeAmount(amounts),providers:[...new Set(selected.map(r=>r.provider))].sort()};
   };
   const previous=collect("previous"),current=collect("current");
   const sameProviders=previous.providers.length>0&&JSON.stringify(previous.providers)===JSON.stringify(current.providers);
   const unassignedDateCount=unassignedDates.filter(r=>r.bucket===bucket&&(provider===null||r.provider===provider)).reduce((sum,r)=>sum+r.count,0);
   const comparable=unassignedDateCount===0&&sameProviders&&previous.missingCount===0&&current.missingCount===0&&previous.valueCzk!==null&&current.valueCzk!==null;
   const difference=comparable?current.valueCzk!-previous.valueCzk!:null;
   const deltaCzk=difference!==null&&Number.isFinite(difference)?difference:null;
   const ratio=deltaCzk!==null&&previous.valueCzk!>0&&current.valueCzk!>=0?deltaCzk/previous.valueCzk!*100:null;
   return {bucket,previous,current,sameProviders,unassignedDateCount,deltaCzk,growthPct:ratio!==null&&Number.isFinite(ratio)?ratio:null};
 });
}
