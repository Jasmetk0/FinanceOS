import type {DatabaseSync} from "node:sqlite";
import {historyWindow,buildHistoryAnalysis,type HistoryValue} from "../shared/ai-history-evidence.ts";
/** Same-day verified snapshots of the same currently recorded account set.
 * Do not use carried-forward chart values, partial sums, or reconstructed prices.
 * Multiple intraday snapshots disqualify that account/day rather than guess. */
export function readHistoryEvidence(db:DatabaseSync,asOf:string){
 const {from,until}=historyWindow(asOf);
 const rows=db.prepare(
  "WITH eligible AS (SELECT id FROM accounts WHERE type IN ('brokerage','crypto','p2p')), "+
  "population AS (SELECT COUNT(*) AS accountCount FROM eligible), "+
  "daily AS (SELECT substr(s.recorded_at,1,10) AS date,s.account_id,COUNT(*) AS n, "+
  "SUM(CASE WHEN s.quality='verified' AND typeof(s.total_value_czk) IN ('integer','real') AND s.total_value_czk>=0 AND s.total_value_czk<=90071992547409 THEN 1 ELSE 0 END) AS valid, "+
  "SUM(s.total_value_czk) AS valueCzk FROM snapshots s JOIN eligible e ON e.id=s.account_id "+
  "WHERE s.recorded_at>=? AND s.recorded_at<? AND date(substr(s.recorded_at,1,10),'+0 days')=substr(s.recorded_at,1,10) GROUP BY date,s.account_id), "+
  "complete AS (SELECT d.date,SUM(d.valueCzk) AS valueCzk FROM daily d CROSS JOIN population p GROUP BY d.date HAVING COUNT(*)=MAX(p.accountCount) AND SUM(CASE WHEN d.n=1 AND d.valid=1 THEN 1 ELSE 0 END)=COUNT(*)) "+
  "SELECT p.accountCount,c.date,c.valueCzk FROM population p LEFT JOIN complete c ON 1=1 ORDER BY c.date"
 ).all(from,until) as unknown as (HistoryValue&{accountCount:number})[];
 return buildHistoryAnalysis(asOf,rows[0]?.accountCount??0,rows.filter(r=>r.date!==null).map(r=>({date:r.date,valueCzk:r.valueCzk})));
}
