import type {DailyIncomeEvidence,IncomeWindow,WindowIncomeEvidence,UnassignedIncomeDate} from "../server/monthly-income-evidence.ts";
import {incomeCalendarWindow} from "./income-calendar.ts";
import {incomeYtdWindows} from "./income-ytd.ts";
import {validCalendarDate} from "./time-machine.ts";
import {INCOME_BUCKETS} from "./monthly-income.ts";

function record(v:unknown):v is Record<string,unknown>{return typeof v==="object"&&v!==null&&!Array.isArray(v);}
function count(v:unknown):v is number{return typeof v==="number"&&Number.isSafeInteger(v)&&v>=0;}
function provider(v:unknown):v is string{return typeof v==="string"&&v.length>0;}
function bucket(v:unknown):boolean{return INCOME_BUCKETS.some(b=>b===v);}
function dailyBucket(v:unknown):boolean{return v==="dividend"||v==="interest";}
function amounts(r:Record<string,unknown>):boolean{
 return provider(r.provider)&&typeof r.knownCzk==="number"&&Number.isFinite(r.knownCzk)&&
 count(r.knownCount)&&count(r.missingCount)&&Number.isSafeInteger(r.knownCount+r.missingCount)&&
 r.knownCount+r.missingCount>0&&(r.knownCount>0||r.knownCzk===0);
}
function unique(seen:Set<string>,parts:unknown[]):boolean{
 const key=JSON.stringify(parts);if(seen.has(key))return false;seen.add(key);return true;
}
function undated(value:unknown,daily:boolean):value is UnassignedIncomeDate[]{
 if(!Array.isArray(value))return false;
 const seen=new Set<string>();
 return value.every(r=>record(r)&&provider(r.provider)&&(daily?dailyBucket(r.bucket):bucket(r.bucket))&&count(r.count)&&r.count>0&&unique(seen,[r.provider,r.bucket]));
}
function dailyRows(value:unknown,from:string,through:string):value is DailyIncomeEvidence[]{
 if(!Array.isArray(value))return false;
 const seen=new Set<string>();
 return value.every(r=>record(r)&&amounts(r)&&dailyBucket(r.bucket)&&typeof r.date==="string"&&
 validCalendarDate(r.date)&&r.date>=from&&r.date<=through&&unique(seen,[r.date,r.provider,r.bucket]));
}
function windowRows(value:unknown,windows:readonly IncomeWindow[]):value is WindowIncomeEvidence[]{
 if(!Array.isArray(value))return false;
 const seen=new Set<string>();
 return value.every(r=>{
  if(!record(r)||!amounts(r)||!bucket(r.bucket)||typeof r.month!=="string"||!validCalendarDate(r.month+"-01"))return false;
  const w=windows.find(w=>w.period===r.period);
  return Boolean(w&&r.month>=w.from.slice(0,7)&&r.month<=w.through.slice(0,7)&&unique(seen,[r.period,r.month,r.provider,r.bucket]));
 });
}
/** Require the actual requested period, finite grouped amounts and unique group
 * keys. Do not repair malformed responses or convert null amounts to zero. */
export function parseIncomeCalendarResponse(value:unknown,asOf:string,month:string){
 const w=incomeCalendarWindow(month,asOf);
 if(!w||!record(value)||value.asOf!==asOf||value.month!==month||
 !dailyRows(value.rows,w.from,w.through)||!undated(value.unassignedDates,true))return null;
 return {asOf,month,rows:value.rows,unassignedDates:value.unassignedDates};
}
export function parseIncomeYtdResponse(value:unknown,asOf:string){
 if(!validCalendarDate(asOf)||asOf<"1901-01-01"||!record(value)||value.asOf!==asOf||!Array.isArray(value.windows))return null;
 const windows=incomeYtdWindows(asOf);
 if(value.windows.length!==windows.length||!windows.every((w,i)=>{
  const actual:unknown=value.windows instanceof Array?value.windows[i]:null;
  return record(actual)&&actual.period===w.period&&actual.from===w.from&&actual.through===w.through;
 })||!windowRows(value.rows,windows)||!undated(value.unassignedDates,false))return null;
 return {asOf,windows,rows:value.rows,unassignedDates:value.unassignedDates};
}
