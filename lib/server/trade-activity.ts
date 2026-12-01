import type {DatabaseSync} from "node:sqlite";
import type {LocalAnalysisPeriod} from "../shared/local-analysis-period.ts";
import {tradeActivityScope,parseTradeActivity} from "../shared/trade-activity.ts";
/** Only recorded buy/sell rows in investment accounts. Signs are deliberately
 * checked, not repaired. No external deposits, transfers, asset names or IDs. */
export function readTradeActivity(db:DatabaseSync,currentMonth:string,period:LocalAnalysisPeriod){
 const scope=tradeActivityScope(currentMonth,period);
 const rows=db.prepare(`
   WITH scoped AS (
     SELECT substr(t.occurred_at,1,7) AS month,t.kind,
        CASE WHEN typeof(t.amount_czk) IN ('integer','real') AND abs(t.amount_czk)<=1e300
          AND ((t.kind='buy' AND t.amount_czk<0) OR (t.kind='sell' AND t.amount_czk>0))
          THEN abs(t.amount_czk) ELSE NULL END AS known
     FROM transactions t JOIN accounts a ON a.id=t.account_id
     WHERE a.type IN ('brokerage','crypto','p2p') AND t.kind IN ('buy','sell')
       AND t.occurred_at>=? AND t.occurred_at<?
       AND COALESCE(t.raw_json,'') NOT LIKE '%"enrichmentOnly":true%'
   )
   SELECT month,kind,COUNT(*) AS count,COUNT(known) AS knownCount,COALESCE(SUM(known),0) AS knownCzk
   FROM scoped GROUP BY month,kind ORDER BY month,kind
 `).all(scope.from+"-01",scope.until+"-01");
 const result={schema:"financeos-trade-activity-v1",currentMonth,period,rows};
 parseTradeActivity(result,period);
 return result;
}
