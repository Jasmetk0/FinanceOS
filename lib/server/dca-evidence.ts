import type { DatabaseSync } from "node:sqlite";
import type { DcaEvidence } from "../shared/dca-calendar";

/** UTC calendar, historical negative CZK buy amounts only; no estimate of missing FX. */
export function readDcaEvidence(db:DatabaseSync,asOf:string):DcaEvidence{
  const time=Date.parse(asOf+"T00:00:00Z");
  if(!Number.isFinite(time)||new Date(time).toISOString().slice(0,10)!==asOf)throw Error("Invalid evidence date");
  const year=Number(asOf.slice(0,4)),firstYear=year-5,lastYear=year+5;
  const assets=db.prepare(`
    SELECT id,symbol,name,provider FROM assets a
    WHERE EXISTS(SELECT 1 FROM holdings h WHERE h.asset_id=a.id)
       OR EXISTS(SELECT 1 FROM transactions t WHERE t.asset_id=a.id AND t.kind='buy')
    ORDER BY symbol,id
  `).all().map(row=>({assetId:String(row.id),label:String(row.symbol)+" · "+String(row.name)+" · "+String(row.provider)+" · "+String(row.id)}));
  const rows=db.prepare(`
    SELECT asset_id,strftime('%Y-%m',occurred_at) AS month,COUNT(*) AS n,
      SUM(CASE WHEN amount_czk<0 AND amount_czk>=-1e300 THEN -amount_czk ELSE 0 END) AS known,
      SUM(CASE WHEN amount_czk<0 AND amount_czk>=-1e300 THEN 0 ELSE 1 END) AS unpriced
    FROM transactions
    WHERE kind='buy' AND asset_id IS NOT NULL AND date(occurred_at)>=? AND date(occurred_at)<=?
    GROUP BY asset_id,month
    ORDER BY asset_id,month
  `).all(String(firstYear)+"-01-01",asOf);
  const unassigned=db.prepare(`SELECT COUNT(*) AS n FROM transactions
    WHERE kind='buy' AND (date(occurred_at) IS NULL OR (asset_id IS NULL AND date(occurred_at)>=? AND date(occurred_at)<=?))`).get(String(firstYear)+"-01-01",asOf);
  return {asOf,firstYear,lastYear,assets,unassignedOrUndatedCount:Number(unassigned?.n??0),
    months:rows.map(r=>({assetId:String(r.asset_id),month:String(r.month),buyCount:Number(r.n),knownCzk:Number(r.known),unpricedCount:Number(r.unpriced)}))};
}
