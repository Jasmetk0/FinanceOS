import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readHistoricalInstrumentEvidence} from "../lib/server/historical-instrument-evidence.ts";
import {buildHistoricalPositionEvidence,parseHistoricalPositions} from "../lib/shared/historical-positions.ts";
import {compareHistoricalConcentration} from "../lib/shared/historical-concentration.ts";
test("historical instrument evidence is date-bounded, identity-specific and conservative",t=>{
 const db=new DatabaseSync(":memory:");t.after(()=>db.close());
 db.exec(`CREATE TABLE assets(id TEXT PRIMARY KEY,symbol TEXT,name TEXT,asset_class TEXT);
 CREATE TABLE transactions(asset_id TEXT,kind TEXT,occurred_at TEXT,quantity REAL,category TEXT,raw_json TEXT);
 CREATE TABLE asset_prices(asset_id TEXT,price_date TEXT,close_czk REAL,PRIMARY KEY(asset_id,price_date));
 INSERT INTO assets VALUES ('a','SAME','A','stock'),('b','SAME','B','etf'),('c','C','C','crypto'),('d','D','D','stock'),('e','E','E','p2p'),('f','F','F','stock'),('g','G','G','stock');
 INSERT INTO transactions(asset_id,kind,occurred_at,quantity) VALUES ('a','buy','2026-01-01T10:00:00Z',-5),('a','sell','2026-01-02T23:59:59Z',2),('a','buy','2026-01-03T00:00:00Z',100),('b','buy','2026-01-01',4),('b','transfer','2026-01-02',-1),('c','buy','2026-01-01',NULL),('d','buy','2026-01-01',2),('e','buy','2026-01-01',2),('f','buy','2026-01-03',1),('g','sell','2026-01-02',1);
 INSERT INTO asset_prices VALUES ('a','2026-01-02',20),('b','2026-01-02',30),('c','2026-01-02',10),('d','2026-01-01',10),('d','2026-01-03',50),('g','2026-01-02',20);`);
 let calls=0;
 const rows=readHistoricalInstrumentEvidence({prepare(sql){calls++;return db.prepare(sql);}},"2026-01-02");
 assert.equal(calls,1);
 const byId=Object.fromEntries(rows.map(row=>[row.assetId,row]));
 assert.deepEqual(Object.keys(byId).sort(),["a","b","c","d","g"]);
 assert.equal(byId.a.netTradeQuantity,3);assert.equal(byId.a.estimatedValueCzk,60);
 assert.equal(byId.b.netTradeQuantity,4);assert.equal(byId.b.otherQuantityEvents,1);assert.equal(byId.b.estimatedValueCzk,null);
 assert.equal(byId.c.missingQuantityCount,1);assert.equal(byId.c.netTradeQuantity,null);
 assert.equal(byId.d.exactCloseCzk,null);assert.equal(byId.d.estimatedValueCzk,null);
 assert.equal(byId.g.netTradeQuantity,-1);assert.equal(byId.g.estimatedValueCzk,null);
 assert.deepEqual(readHistoricalInstrumentEvidence(db,"1900-01-01"),[]);
});

test("enrichment duplicates and uncertain ledger events cannot inflate historical values",t=>{
 const db=new DatabaseSync(":memory:");t.after(()=>db.close());
 db.exec(`CREATE TABLE assets(id TEXT PRIMARY KEY,symbol TEXT,name TEXT,asset_class TEXT);
 CREATE TABLE transactions(asset_id TEXT,kind TEXT,occurred_at TEXT,quantity REAL,category TEXT,raw_json TEXT);
 CREATE TABLE asset_prices(asset_id TEXT,price_date TEXT,close_czk REAL,PRIMARY KEY(asset_id,price_date));`);
 const asset=db.prepare("INSERT INTO assets VALUES(?,?,?,'stock')");
 const price=db.prepare("INSERT INTO asset_prices VALUES(?,?,?)");
 for(const id of ["normal","review","invalid-date","bad-json","bad-flag","only-extra","future","zero","unknown-day"]){
   asset.run(id,id,id);
   for(const date of ["2026-01-01","2026-01-02"])price.run(id,date,10);
 }
 const put=db.prepare("INSERT INTO transactions VALUES(?,?,?,?,?,?)");
 for(const id of ["normal","review","invalid-date","bad-json","bad-flag","future","zero"])put.run(id,"buy","2026-01-01",2,null,null);
 put.run("normal","buy","2026-01-02",100,null,'{ "enrichmentOnly" : true }');
 put.run("normal","buy","2026-01-02",1,null,'{"enrichmentOnly":false}');
 put.run("normal","buy","2026-01-02",1,null,'{"note":"enrichmentOnly"}');
 put.run("review","buy","2026-01-02",100,"trading212_order_review",null);
 put.run("invalid-date","buy","2026-02-30",100,null,null);
 put.run("bad-json","buy","2026-01-02",100,null,'{"enrichmentOnly":');
 put.run("bad-flag","sell","2026-01-02",100,null,'{"enrichmentOnly":"true"}');
 put.run("only-extra","buy","2026-01-01",100,null,'{"enrichmentOnly":true}');
 put.run("future","adjustment","2026-01-03",100,"trading212_order_review",null);
 put.run("zero","sell","2026-01-02",2,null,null);
 put.run("unknown-day","buy","not-a-date",100,null,null);
 const first=readHistoricalInstrumentEvidence(db,"2026-01-01");
 const last=readHistoricalInstrumentEvidence(db,"2026-01-02");
 const by=Object.fromEntries(last.map(r=>[r.assetId,r]));
 assert.equal(by.normal.buyCount,3);
 assert.equal(by.normal.netTradeQuantity,4);
 assert.equal(by.normal.estimatedValueCzk,40);
 assert.equal(by.review.buyCount,1);
 for(const id of ["review","invalid-date","bad-json","bad-flag","unknown-day"]){
   assert.equal(by[id].otherQuantityEvents,1,id);
   assert.equal(by[id].estimatedValueCzk,null,id);
 }
 assert.equal(by["unknown-day"].netTradeQuantity,null);
 assert.equal(by["only-extra"],undefined);
 assert.equal(by.future.estimatedValueCzk,20);
 assert.equal(by.zero.netTradeQuantity,0);
 assert.equal(by.zero.estimatedValueCzk,null);
 const positions=parseHistoricalPositions(buildHistoricalPositionEvidence("2026-01-01","2026-01-02",first,last),"2026-01-01","2026-01-02");
 assert.equal(positions.rows.find(r=>r.assetId==="review").last.quantity,null);
 assert.equal(positions.rows.find(r=>r.assetId==="review").attribution,null);
 const concentration=compareHistoricalConcentration("2026-01-01","2026-01-02",first,last);
 assert.equal(concentration.comparable,false);
 assert.equal(concentration.change.largestPp,null);
 assert.throws(()=>readHistoricalInstrumentEvidence(db,"2026-02-30"),RangeError);
});
