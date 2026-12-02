import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readPricedHistoryInputs} from "../lib/server/priced-history-inputs.ts";
test("batch reads exact instrument prices and signed quantity events in chronological order",t=>{
 const db=new DatabaseSync(":memory:");t.after(()=>db.close());
 db.exec(`CREATE TABLE assets(id TEXT PRIMARY KEY);
 CREATE TABLE transactions(asset_id TEXT,kind TEXT,occurred_at TEXT,quantity REAL,category TEXT,raw_json TEXT);
 CREATE TABLE asset_prices(asset_id TEXT,price_date TEXT,close_czk REAL);
 INSERT INTO assets VALUES ('a'),('b'),('unpriced'),('empty');
 INSERT INTO asset_prices VALUES ('a','2026-01-03',12),('a','2026-01-01',10),('a','2026-01-02',NULL),('b','2026-01-02',20),('empty','2026-01-01',0),('unpriced','2026-01-01',NULL),('orphan','2026-01-01',100);
 INSERT INTO transactions(asset_id,kind,occurred_at,quantity) VALUES ('a','sell','2026-01-03',2),('a','buy','2026-01-01',-5),('a','transfer','2026-01-01',-1),('a','dividend','2026-01-01',99),('a','deposit','2026-01-02',2),('b','withdrawal','2026-01-01',-3),('b','interest','2026-01-02',1),('b','adjustment','2026-01-03',-0.5),('unpriced','buy','2026-01-01',100),('orphan','buy','2026-01-01',100);`);
 let calls=0;
 const {eventsByAsset,priceByAssetDate}=readPricedHistoryInputs({prepare(sql){calls++;return db.prepare(sql);}});
 assert.equal(calls,2);
 assert.deepEqual([...eventsByAsset],[["a",[{date:"2026-01-01",delta:5},{date:"2026-01-01",delta:-1},{date:"2026-01-02",delta:2},{date:"2026-01-03",delta:-2}]],["b",[{date:"2026-01-01",delta:-3},{date:"2026-01-02",delta:1},{date:"2026-01-03",delta:-0.5}]]]);
 assert.deepEqual([...priceByAssetDate].map(([id,rows])=>[id,[...rows]]),[["a",[["2026-01-01",10],["2026-01-03",12]]],["b",[["2026-01-02",20]]]]);
 const asset=db.prepare("INSERT INTO assets VALUES (?)"),price=db.prepare("INSERT INTO asset_prices VALUES (?,'2026-01-01',1)");
 for(let i=0;i<1000;i++){asset.run("x"+i);price.run("x"+i);}
 calls=0;assert.equal(readPricedHistoryInputs({prepare(sql){calls++;return db.prepare(sql);}}).priceByAssetDate.size,1002);
 assert.equal(calls,2);
});

test("priced reconstruction excludes the entire affected instrument, not just the ambiguous delta",t=>{
 const db=new DatabaseSync(":memory:");t.after(()=>db.close());
 db.exec(`CREATE TABLE assets(id TEXT PRIMARY KEY);
 CREATE TABLE transactions(asset_id TEXT,kind TEXT,occurred_at TEXT,quantity REAL,category TEXT,raw_json TEXT);
 CREATE TABLE asset_prices(asset_id TEXT,price_date TEXT,close_czk REAL);
 INSERT INTO assets VALUES ('a'),('b');
 INSERT INTO asset_prices VALUES ('a','2026-01-01',10),('b','2026-01-01',20);
 INSERT INTO transactions(asset_id,kind,occurred_at,quantity,category) VALUES ('a','buy','2026-01-01',2,NULL),('a','adjustment','2026-01-02',4,'trading212_order_review'),('b','buy','2026-01-01',3,NULL);`);
 const result=readPricedHistoryInputs(db);
 assert.equal(result.eventsByAsset.has("a"),false);
 assert.deepEqual([...result.excludedAssetIds],["a"]);
 assert.deepEqual(result.eventsByAsset.get("b"),[{date:"2026-01-01",delta:3}]);
});

test("reconstruction ignores enrichment and quarantines unprovable quantities or dates without affecting other assets",t=>{
 const db=new DatabaseSync(":memory:");t.after(()=>db.close());
 db.exec(`CREATE TABLE assets(id TEXT PRIMARY KEY);
 CREATE TABLE transactions(asset_id TEXT,kind TEXT,occurred_at TEXT,quantity REAL,category TEXT,raw_json TEXT);
 CREATE TABLE asset_prices(asset_id TEXT,price_date TEXT,close_czk REAL);`);
 const a=db.prepare("INSERT INTO assets VALUES(?)"),p=db.prepare("INSERT INTO asset_prices VALUES(?,?,?)");
 const put=db.prepare("INSERT INTO transactions VALUES(?,?,?,?,?,?)");
 for(const id of ["ok","missing","invalid","metadata","flag","array","review","extra"]){
   a.run(id);p.run(id,"2026-01-01",10);
   put.run(id,"buy","2026-01-01",2,null,null);
 }
 put.run("ok","buy","2026-01-02",1,null,'{"enrichmentOnly":false}');
 put.run("ok","buy","2026-01-02",100,null,'{ "enrichmentOnly": true }');
 put.run("ok","deposit","2026-01-02",null,null,null);
 put.run("missing","buy","2026-01-02",null,null,null);
 put.run("invalid","sell","2026-02-30",1,null,null);
 put.run("metadata","buy","2026-01-02",1,null,'{');
 put.run("flag","buy","2026-01-02",1,null,'{"enrichmentOnly":"false"}');
 put.run("array","buy","2026-01-02",1,null,'[]');
 put.run("review","buy","2026-01-02",1,"trading212_order_review",'{"enrichmentOnly":true}');
 put.run("extra","buy","not-a-date",100,null,'{"enrichmentOnly":true}');
 for(const [date,value] of [["2026-01-02",0],["2026-01-03",-1],["2026-02-30",10],["2026-01-04","bad"]])p.run("ok",date,value);
 const result=readPricedHistoryInputs(db);
 assert.deepEqual([...result.eventsByAsset.keys()],["extra","ok"]);
 assert.deepEqual([...result.excludedAssetIds],["array","flag","invalid","metadata","missing","review"]);
 assert.deepEqual(result.eventsByAsset.get("ok"),[{date:"2026-01-01",delta:2},{date:"2026-01-02",delta:1}]);
 assert.deepEqual(result.eventsByAsset.get("extra"),[{date:"2026-01-01",delta:2}]);
 assert.deepEqual([...result.priceByAssetDate.get("ok")],[["2026-01-01",10]]);
});
