import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {compareHistoricalPriceImport,requireMatchingPriceReview,StalePriceImportReview,fillMissingHistoricalPriceFx} from "../lib/server/historical-price-review.ts";
function fixture(t){
 const db=new DatabaseSync(":memory:");t.after(()=>db.close());
 db.exec("CREATE TABLE assets(id TEXT PRIMARY KEY,provider TEXT,external_id TEXT,symbol TEXT,currency TEXT);CREATE TABLE asset_prices(asset_id TEXT,price_date TEXT,close REAL,currency TEXT,close_czk REAL,source TEXT,imported_at TEXT,PRIMARY KEY(asset_id,price_date));INSERT INTO assets VALUES ('a','p','x','ABC','USD'),('b','p','y','ABC','USD');INSERT INTO asset_prices VALUES ('a','2026-01-01',10,'USD',250,'old','stamp'),('a','2026-01-02',20,'USD',500,'old','stamp'),('b','2026-01-03',100,'USD',2500,'other','stamp');");
 return db;
}
const rows=[{priceDate:"2026-01-03",close:30,currency:"USD"},{priceDate:"2026-01-02",close:21,currency:"USD"},{priceDate:"2026-01-01",close:10,currency:"USD"}];
test("read-only comparison distinguishes new, unchanged and conflicting exact asset days",t=>{
 const db=fixture(t);
 const result=compareHistoricalPriceImport(db,"a","new",rows);
 assert.deepEqual([result.summary.newCount,result.summary.unchanged,result.summary.changedCount],[1,1,1]);
 assert.equal(result.summary.examples[0].oldClose,20);
 assert.equal(result.summary.examples[0].newClose,21);
 assert.equal(result.summary.examples[0].oldSource,"old");
 assert.equal(result.newRows[0].priceDate,"2026-01-03");
 assert.equal(db.prepare("SELECT count(*) n FROM asset_prices").get().n,3);
 assert.equal(compareHistoricalPriceImport(db,"a","new",[...rows].reverse()).fingerprint,result.fingerprint);
});
test("stale review detects relevant price, FX, provenance, asset and approved input changes",t=>{
 const db=fixture(t);
 const fingerprint=()=>compareHistoricalPriceImport(db,"a","new",rows).fingerprint;
 const original=fingerprint();
 db.exec("UPDATE asset_prices SET close=101 WHERE asset_id='b'");
 assert.equal(fingerprint(),original);
 db.exec("UPDATE asset_prices SET close_czk=251 WHERE asset_id='a' AND price_date='2026-01-01'");
 assert.throws(()=>requireMatchingPriceReview(original,fingerprint()),StalePriceImportReview);
 const current=fingerprint();
 requireMatchingPriceReview(current,fingerprint());
 assert.notEqual(compareHistoricalPriceImport(db,"a","different",rows).fingerprint,current);
 assert.notEqual(compareHistoricalPriceImport(db,"a","new",rows.map(r=>({...r,close:r.close+1}))).fingerprint,current);
 db.exec("UPDATE asset_prices SET source='updated' WHERE asset_id='a' AND price_date='2026-01-02'");
 assert.notEqual(fingerprint(),current);
 const next=fingerprint();
 db.exec("UPDATE assets SET external_id='z' WHERE id='a'");
 assert.notEqual(fingerprint(),next);
 assert.throws(()=>requireMatchingPriceReview(undefined,fingerprint()),StalePriceImportReview);
});

test("FX repair fills only null conversion of exact unchanged price, preserving provenance",t=>{
 const db=fixture(t);
 db.exec("UPDATE asset_prices SET close_czk=NULL WHERE asset_id='a' AND price_date='2026-01-01'");
 const comparison=compareHistoricalPriceImport(db,"a","new",rows);
 assert.equal(comparison.summary.unchanged,1);
 assert.equal(comparison.summary.repairableFx,1);
 assert.deepEqual(comparison.repairRows,[rows[2]]);
 const before={...db.prepare("SELECT * FROM asset_prices WHERE asset_id='a' AND price_date='2026-01-01'").get()};
 db.exec("BEGIN IMMEDIATE");
 assert.equal(fillMissingHistoricalPriceFx(db,"a",[{...rows[2],closeCzk:240}]),1);
 db.exec("COMMIT");
 const after={...db.prepare("SELECT * FROM asset_prices WHERE asset_id='a' AND price_date='2026-01-01'").get()};
 assert.deepEqual(after,{...before,close_czk:240});
 assert.equal(compareHistoricalPriceImport(db,"a","new",rows).summary.repairableFx,0);
 assert.throws(()=>requireMatchingPriceReview(comparison.fingerprint,compareHistoricalPriceImport(db,"a","new",rows).fingerprint),StalePriceImportReview);
 assert.throws(()=>fillMissingHistoricalPriceFx(db,"a",[{...rows[2],closeCzk:250}]),StalePriceImportReview);
 assert.throws(()=>fillMissingHistoricalPriceFx(db,"a",[{...rows[2],closeCzk:0}]),/Invalid historical FX repair/);
 assert.equal(db.prepare("SELECT close_czk FROM asset_prices WHERE asset_id='a' AND price_date='2026-01-01'").get().close_czk,240);
});
