import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readCurrencyEvidence} from "../lib/server/currency-evidence.ts";
import {currencyBucket,summarizeCurrencyEvidence,UNKNOWN_CURRENCY} from "../lib/shared/currency-evidence.ts";
function fixture(t){
 const db=new DatabaseSync(":memory:");t.after(()=>db.close());
 db.exec(`CREATE TABLE accounts(id TEXT PRIMARY KEY,provider TEXT,type TEXT);
 CREATE TABLE assets(id TEXT PRIMARY KEY,asset_class TEXT,currency TEXT);
 CREATE TABLE holdings(account_id TEXT,asset_id TEXT,currency TEXT,market_value_czk REAL);
 INSERT INTO accounts VALUES ('a','t212','brokerage'),('b','kraken','crypto'),('c','bank','cash');
 INSERT INTO assets VALUES ('x','etf','EUR'),('y','stock','GBp'),('z','crypto','USD'),('u','other','BTC');
 INSERT INTO holdings VALUES ('a','x','CZK',1000),('a','y','GBX',500),('b','z','USD',200),('b','u','???',100),('a','z','USD',-20),('a','z','USD',0),('a','z','USD',NULL),('c','x','EUR',9999);`);
 return db;
}
test("instrument currency and valuation currency remain different with conserved totals",t=>{
 const e=readCurrencyEvidence(fixture(t)),d=summarizeCurrencyEvidence(e.rows);
 assert.equal(d.totalCzk,1800);assert.equal(d.holdingCount,4);
 assert.equal(d.instrument.find(r=>r.currency==="EUR").valueCzk,1000);
 assert.equal(d.valuation.find(r=>r.currency==="CZK").valueCzk,1000);
 assert.equal(d.instrument.find(r=>r.currency==="GBP").valueCzk,500);
 assert.equal(d.valuation.find(r=>r.currency==="GBP").valueCzk,500);
 assert.equal(d.pairs.reduce((s,r)=>s+r.valueCzk,0),1800);
 assert.equal(d.instrument.reduce((s,r)=>s+r.valueCzk,0),1800);
 assert.equal(d.valuation.reduce((s,r)=>s+r.valueCzk,0),1800);
 assert.equal(d.unknownInstrumentCzk,100);assert.equal(d.unknownValuationCzk,100);
});
test("negative zero and invalid valuations excluded; bank accounts not double counted",t=>{
 const e=readCurrencyEvidence(fixture(t));
 assert.equal(e.excludedCount,3);assert.equal(e.zeroCount,1);assert.equal(e.negativeCzk,-20);
});
test("filtering recalculates both denominators without mixing currencies",t=>{
 const e=readCurrencyEvidence(fixture(t));
 const d=summarizeCurrencyEvidence(e.rows.filter(r=>r.assetClass==="etf"));
 assert.equal(d.totalCzk,1000);assert.equal(d.instrument[0].weightPct,100);assert.equal(d.valuation[0].weightPct,100);
 assert.deepEqual(summarizeCurrencyEvidence([]).pairs,[]);
});
test("minor-unit codes normalize only group label, unknown codes not inferred as fiat",()=>{
 assert.equal(currencyBucket("GBp"),"GBP");assert.equal(currencyBucket("gbx"),"GBP");
 assert.equal(currencyBucket("GBP"),"GBP");assert.equal(currencyBucket(" eur "),"EUR");
 assert.equal(currencyBucket("BTC"),UNKNOWN_CURRENCY);assert.equal(currencyBucket(null),UNKNOWN_CURRENCY);
});
test("invalid aggregates fail closed",()=>{
 const r={assetClass:"etf",provider:"x",instrumentCurrency:"USD",valuationCurrency:"CZK",valueCzk:100,holdingCount:1};
 assert.throws(()=>summarizeCurrencyEvidence([{...r,valueCzk:NaN}]));
 assert.throws(()=>summarizeCurrencyEvidence([{...r,holdingCount:0}]));
});
