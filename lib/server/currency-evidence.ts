import type {DatabaseSync} from "node:sqlite";
import {currencyBucket,summarizeCurrencyEvidence} from "../shared/currency-evidence.ts";
/** Separate positive holding values from nonpositive/invalid rows.
 * Account balances are deliberately not added: they may overlap holdings. */
export function readCurrencyEvidence(db:DatabaseSync){
 db.exec("SAVEPOINT currency_evidence");
 try{
   const rows=db.prepare(`
     SELECT a.asset_class,ac.provider,a.currency AS instrument_currency,h.currency AS valuation_currency,
       SUM(h.market_value_czk) AS value_czk,COUNT(*) AS n
     FROM holdings h JOIN assets a ON a.id=h.asset_id JOIN accounts ac ON ac.id=h.account_id
     WHERE ac.type IN ('brokerage','crypto','p2p') AND h.market_value_czk>0 AND h.market_value_czk<=1e300
     GROUP BY a.asset_class,ac.provider,a.currency,h.currency
   `).all().map(r=>({assetClass:String(r.asset_class),provider:String(r.provider),instrumentCurrency:currencyBucket(r.instrument_currency),valuationCurrency:currencyBucket(r.valuation_currency),valueCzk:Number(r.value_czk),holdingCount:Number(r.n)}));
   const omitted=db.prepare(`
     SELECT COUNT(*) AS n,
       SUM(CASE WHEN h.market_value_czk<0 AND h.market_value_czk>=-1e300 THEN h.market_value_czk ELSE 0 END) AS negative,
       SUM(CASE WHEN h.market_value_czk=0 THEN 1 ELSE 0 END) AS zero_count
     FROM holdings h JOIN accounts ac ON ac.id=h.account_id
     WHERE ac.type IN ('brokerage','crypto','p2p') AND (h.market_value_czk IS NULL OR h.market_value_czk<=0 OR h.market_value_czk>1e300)
   `).get();
   const negativeCzk=Number(omitted?.negative??0);
   if(!Number.isFinite(negativeCzk))throw new RangeError("Neplatný součet záporných pozic.");
   const result={rows,excludedCount:Number(omitted?.n??0),zeroCount:Number(omitted?.zero_count??0),negativeCzk};
   // Validate every aggregate before leaving the read transaction.
   summarizeCurrencyEvidence(rows);
   db.exec("RELEASE currency_evidence");
   return result;
 }catch(e){db.exec("ROLLBACK TO currency_evidence");db.exec("RELEASE currency_evidence");throw e;}
}
