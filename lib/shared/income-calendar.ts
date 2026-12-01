import type {DailyIncomeEvidence} from "../server/monthly-income-evidence.ts";
import {validCalendarDate} from "./time-machine.ts";
import {knownIncomeAmount} from "./monthly-income.ts";
export function incomeCalendarWindow(month:string,asOf:string){
 if(!validCalendarDate(asOf)||asOf<"1901-01-01"||!/^\d{4}-\d{2}$/.test(month)||!validCalendarDate(month+"-01")||month<"1900-01"||month>asOf.slice(0,7))return null;
 const first=new Date(month+"-01T00:00:00Z");
 const next=new Date(first);next.setUTCMonth(next.getUTCMonth()+1);
 next.setUTCDate(0);
 const last=next.toISOString().slice(0,10);
 return {month,from:month+"-01",through:last<asOf?last:asOf,days:next.getUTCDate(),leading:(first.getUTCDay()+6)%7};
}
type Amount={knownCzk:number;knownCount:number;missingCount:number};
const empty=():Amount=>({knownCzk:0,knownCount:0,missingCount:0});
export function buildIncomeCalendar(window:NonNullable<ReturnType<typeof incomeCalendarWindow>>,rows:readonly DailyIncomeEvidence[],provider:string|null){
 const days=Array.from({length:window.days},(_,i)=>({date:window.month+"-"+String(i+1).padStart(2,"0"),dividend:empty(),interest:empty()}));
 const byDate=new Map(days.map(d=>[d.date,d]));
 for(const row of rows){
   if(row.date>window.through||(provider!==null&&row.provider!==provider)||(row.bucket!=="dividend"&&row.bucket!=="interest"))continue;
   const day=byDate.get(row.date);if(!day)continue;
   const a=day[row.bucket];a.knownCzk+=row.knownCzk;a.knownCount+=row.knownCount;a.missingCount+=row.missingCount;
 }
 return days.map(d=>({...d,future:d.date>window.through,count:d.dividend.knownCount+d.dividend.missingCount+d.interest.knownCount+d.interest.missingCount,dividendCzk:knownIncomeAmount(d.dividend),interestCzk:knownIncomeAmount(d.interest)}));
}
