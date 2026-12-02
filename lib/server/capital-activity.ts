import type {DatabaseSync} from "node:sqlite";
import type {LocalAnalysisPeriod} from "../shared/local-analysis-period.ts";
import {tradeActivityScope} from "../shared/trade-activity.ts";
import {parseCapitalActivity} from "../shared/capital-activity.ts";
import {VALID_CZK} from "./performance-flow-gaps.ts";
/** Same owner-capital classification/sign convention as portfolio performance.
 * Group by recorded occurred_at month, not reconstructed statement dates. */
export function readCapitalActivity(db:DatabaseSync,currentMonth:string,period:LocalAnalysisPeriod){
 const scope=tradeActivityScope(currentMonth,period);
 const rows=db.prepare(`
   WITH scoped AS (
     SELECT substr(t.occurred_at,1,7) AS month,
       CASE WHEN t.kind IN ('deposit','withdrawal') AND
         (t.flow_scope='external' OR (t.flow_scope='legacy' AND t.provider IN ('kraken','investown','mintos')))
         THEN t.kind ELSE 'unclassified' END AS kind,
       t.amount_czk,t.provider,t.flow_scope,CASE WHEN ${VALID_CZK} THEN 1 ELSE 0 END AS valid
     FROM transactions t JOIN accounts a ON a.id=t.account_id
     WHERE a.type IN ('brokerage','crypto','p2p') AND t.occurred_at>=? AND t.occurred_at<?
       AND COALESCE(t.raw_json,'') NOT LIKE '%"enrichmentOnly":true%'
       AND ((t.kind IN ('deposit','withdrawal') AND
          (t.flow_scope='external' OR t.flow_scope='unclassified' OR t.flow_scope='legacy'))
          OR (t.kind IN ('transfer','adjustment') AND t.flow_scope='unclassified'))
   ), valued AS (
     SELECT month,kind,CASE WHEN kind!='unclassified' AND valid=1 THEN
       CASE WHEN provider IN ('investown','mintos') THEN amount_czk
         WHEN kind='deposit' THEN abs(amount_czk) ELSE -abs(amount_czk) END
       ELSE NULL END AS known,
       CASE WHEN kind!='unclassified' AND flow_scope='legacy' THEN 1 ELSE 0 END AS legacy
     FROM scoped
   )
   SELECT month,kind,COUNT(*) AS count,COUNT(known) AS knownCount,
      COALESCE(SUM(known),0) AS knownCzk,SUM(legacy) AS legacyCount
   FROM valued GROUP BY month,kind ORDER BY month,kind
 `).all(scope.from+"-01",scope.until+"-01");
 const result={schema:"financeos-capital-activity-v1",currentMonth,period,rows};
 parseCapitalActivity(result,period);
 return result;
}
