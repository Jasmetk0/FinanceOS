import type {DatabaseSync} from "node:sqlite";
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
/** Both comparison windows read in one SQLite statement/snapshot. */
export function readIncomeWindows(db:DatabaseSync,windows:readonly IncomeWindow[]){
 if(windows.length<1||windows.length>2)throw new RangeError("Invalid income windows");
 const placeholders=windows.map(()=>"(?,?,?)").join(",");
 const rows=db.prepare(`
   WITH windows(period,first_day,last_day) AS (VALUES ${placeholders}), classified AS (
    SELECT w.period,substr(t.occurred_at,1,7) AS month,t.provider,t.amount_czk,
     CASE WHEN t.kind='dividend' THEN 'dividend'
          WHEN t.kind='interest' THEN 'interest'
          WHEN t.kind='fee' AND t.category='withholding_tax' THEN 'withholding'
          WHEN t.kind='income' AND t.category IN ('card_cashback','external_reward','referral_reward','campaign_reward') THEN 'reward' END AS bucket
    FROM transactions t JOIN accounts a ON a.id=t.account_id CROSS JOIN windows w
    WHERE a.type IN ('brokerage','crypto','p2p')
      AND substr(t.occurred_at,1,10) BETWEEN w.first_day AND w.last_day
      AND (t.kind IN ('dividend','interest','income') OR (t.kind='fee' AND t.category='withholding_tax'))
   )
   SELECT period,month,provider,bucket,
     SUM(CASE WHEN typeof(amount_czk) IN ('integer','real') AND ABS(amount_czk)<=1.7976931348623157e308 THEN amount_czk ELSE 0 END) AS known,
     SUM(CASE WHEN typeof(amount_czk) IN ('integer','real') AND ABS(amount_czk)<=1.7976931348623157e308 THEN 1 ELSE 0 END) AS known_count,
     SUM(CASE WHEN typeof(amount_czk) IN ('integer','real') AND ABS(amount_czk)<=1.7976931348623157e308 THEN 0 ELSE 1 END) AS missing_count
   FROM classified WHERE bucket IS NOT NULL GROUP BY period,month,provider,bucket ORDER BY period,month,provider,bucket
 `).all(...windows.flatMap(w=>[w.period,w.from,w.through]));
 return rows.map((r):WindowIncomeEvidence=>({period:String(r.period) as IncomeWindow["period"],month:String(r.month),provider:String(r.provider),bucket:String(r.bucket) as IncomeBucket,knownCzk:Number(r.known),knownCount:Number(r.known_count),missingCount:Number(r.missing_count)}));
}
export function readMonthlyIncomeEvidence(db:DatabaseSync,asOf:string){
 const months=incomeCalendarMonths(asOf);
 const rows=readIncomeWindows(db,[{period:"current",from:months[0]+"-01",through:asOf}]).map(({period,...row})=>{void period;return row;});
 return {asOf,months,rows};
}
