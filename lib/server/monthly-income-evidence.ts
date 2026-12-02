import type {DatabaseSync} from "node:sqlite";
import {recordedReportDay} from "../shared/recorded-report-day.ts";
export type IncomeBucket="dividend"|"interest"|"withholding"|"reward";
export type IncomeEvidence={month:string;provider:string;bucket:IncomeBucket;knownCzk:number;knownCount:number;missingCount:number};
export function incomeCalendarMonths(asOf:string){
 // Twelve calendar months including the current (possibly partial) month.
 const start=new Date(asOf+"T00:00:00Z");
 start.setUTCDate(1);start.setUTCMonth(start.getUTCMonth()-11);
 const months=Array.from({length:12},(_,i)=>{
   const date=new Date(start);date.setUTCMonth(date.getUTCMonth()+i);return date.toISOString().slice(0,7);
 });
 return months;
}
export type IncomeWindow={period:"current"|"previous";from:string;through:string};
export type WindowIncomeEvidence=IncomeEvidence&{period:IncomeWindow["period"]};
export type UnassignedIncomeDate={provider:string;bucket:IncomeBucket;count:number};
/** Both comparison windows read in one SQLite statement/snapshot. */
function readGroupedIncomeWindows(db:DatabaseSync,windows:readonly IncomeWindow[],grain:"month"|"day"){
 const dateLength=grain==="day"?10:7;
 if(windows.length<1||windows.length>2)throw new RangeError("Invalid income windows");
 const placeholders=windows.map(()=>"(?,?,?)").join(",");
 // The same calendar validator as annual reports. Register a pure scalar
 // function on this connection; no database writes or timezone inference.
 db.function("financeos_recorded_report_day",{deterministic:true},recordedReportDay);
 const rows=db.prepare(`
   WITH windows(period,first_day,last_day) AS (VALUES ${placeholders}), relevant AS MATERIALIZED (
    SELECT financeos_recorded_report_day(t.occurred_at) AS report_day,t.provider,t.amount_czk,
     CASE WHEN t.kind='dividend' THEN 'dividend'
          WHEN t.kind='interest' THEN 'interest'
          WHEN t.kind='fee' AND t.category='withholding_tax' THEN 'withholding'
          WHEN t.kind='income' AND t.category IN ('card_cashback','external_reward','referral_reward','campaign_reward') THEN 'reward' END AS bucket
    FROM transactions t JOIN accounts a ON a.id=t.account_id
    WHERE a.type IN ('brokerage','crypto','p2p')
      AND (t.kind IN ('dividend','interest') OR (t.kind='fee' AND t.category='withholding_tax') OR
        (t.kind='income' AND t.category IN ('card_cashback','external_reward','referral_reward','campaign_reward')))
   ), classified AS (
    SELECT w.period,substr(r.report_day,1,${dateLength}) AS date_key,r.provider,r.amount_czk,r.bucket
    FROM relevant r CROSS JOIN windows w WHERE r.report_day BETWEEN w.first_day AND w.last_day
   )
   SELECT period,date_key,provider,bucket,
     SUM(CASE WHEN typeof(amount_czk) IN ('integer','real') AND ABS(amount_czk)<=1.7976931348623157e308 THEN amount_czk ELSE 0 END) AS known,
     SUM(CASE WHEN typeof(amount_czk) IN ('integer','real') AND ABS(amount_czk)<=1.7976931348623157e308 THEN 1 ELSE 0 END) AS known_count,
     SUM(CASE WHEN typeof(amount_czk) IN ('integer','real') AND ABS(amount_czk)<=1.7976931348623157e308 THEN 0 ELSE 1 END) AS missing_count
   FROM classified WHERE bucket IS NOT NULL GROUP BY period,date_key,provider,bucket
   UNION ALL
   SELECT 'unassigned',NULL,provider,bucket,0,0,COUNT(*) FROM relevant
   WHERE report_day IS NULL AND bucket IS NOT NULL GROUP BY provider,bucket
   ORDER BY period,date_key,provider,bucket
 `).all(...windows.flatMap(w=>[w.period,w.from,w.through]));
 const unassignedDates:UnassignedIncomeDate[]=rows.filter(r=>r.period==="unassigned").map(r=>({provider:String(r.provider),bucket:String(r.bucket) as IncomeBucket,count:Number(r.missing_count)}));
 return {unassignedDates,rows:rows.filter(r=>r.period!=="unassigned").map(r=>({period:String(r.period) as IncomeWindow["period"],dateKey:String(r.date_key),provider:String(r.provider),bucket:String(r.bucket) as IncomeBucket,knownCzk:Number(r.known),knownCount:Number(r.known_count),missingCount:Number(r.missing_count)}))};
}
export function readIncomeWindowEvidence(db:DatabaseSync,windows:readonly IncomeWindow[]){
 const result=readGroupedIncomeWindows(db,windows,"month");
 return {unassignedDates:result.unassignedDates,rows:result.rows.map(({dateKey,...row})=>({...row,month:dateKey}))};
}
export function readIncomeWindows(db:DatabaseSync,windows:readonly IncomeWindow[]):WindowIncomeEvidence[]{
 return readIncomeWindowEvidence(db,windows).rows;
}
export type DailyIncomeEvidence=Omit<IncomeEvidence,"month"|"bucket">&{date:string;bucket:"dividend"|"interest"};
export function readDailyIncomeReport(db:DatabaseSync,from:string,through:string){
 const result=readGroupedIncomeWindows(db,[{period:"current",from,through}],"day");
 const rows:DailyIncomeEvidence[]=result.rows.flatMap(({dateKey,period,bucket,...row})=>{
   void period;
   return bucket==="dividend"||bucket==="interest"?[{...row,date:dateKey,bucket}]:[];
 });
 return {rows,unassignedDates:result.unassignedDates.filter(r=>r.bucket==="dividend"||r.bucket==="interest")};
}
export function readDailyIncomeEvidence(db:DatabaseSync,from:string,through:string):DailyIncomeEvidence[]{
 return readDailyIncomeReport(db,from,through).rows;
}
export function readMonthlyIncomeEvidence(db:DatabaseSync,asOf:string){
 const months=incomeCalendarMonths(asOf);
 const result=readIncomeWindowEvidence(db,[{period:"current",from:months[0]+"-01",through:asOf}]);
 const rows=result.rows.map(({period,...row})=>{void period;return row;});
 return {asOf,months,rows,unassignedDates:result.unassignedDates};
}
