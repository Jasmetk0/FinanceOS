import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readHistoricalSaleScenarios} from "../lib/server/historical-sale-scenarios.ts";
function fixture(t){
 const db=new DatabaseSync(":memory:");t.after(()=>db.close());
 db.exec(`CREATE TABLE assets(id TEXT PRIMARY KEY,symbol TEXT,name TEXT,asset_class TEXT);
 CREATE TABLE transactions(id TEXT PRIMARY KEY,asset_id TEXT,kind TEXT,occurred_at TEXT,quantity REAL,amount_czk REAL);
 CREATE TABLE asset_prices(asset_id TEXT,price_date TEXT,close_czk REAL,PRIMARY KEY(asset_id,price_date));
 INSERT INTO assets VALUES ('a','SAME','A','stock'),('b','SAME','B','etf'),('c','C','C','crypto');
 INSERT INTO transactions VALUES ('s1','a','sell','2026-01-01',-2,100),('s2','b','sell','2026-01-01',2,100),('s3','c','sell','2026-01-01',NULL,100),('s4','a','sell','2026-01-02',2,100),('s5','a','buy','2026-01-01',2,-100),('s6','a','sell','2026-01-01',1,NULL);
 INSERT INTO asset_prices VALUES ('a','2026-01-02',70),('b','2026-01-03',100),('c','2026-01-02',100);`);
 return db;
}
test("sale scenarios use exact instrument/day, no same-day sale or future prices, preserve missing inputs",t=>{
 const db=fixture(t),result=readHistoricalSaleScenarios(db,"2026-01-02");
 const rows=Object.fromEntries(result.rows.map(r=>[r.id,r]));
 assert.deepEqual(Object.keys(rows).sort(),["s1","s2","s3","s6"]);
 assert.equal(rows.s1.hypotheticalValueCzk,140);assert.equal(rows.s1.differenceCzk,40);
 assert.equal(rows.s2.hypotheticalValueCzk,null);assert.equal(rows.s3.hypotheticalValueCzk,null);
 assert.equal(rows.s6.hypotheticalValueCzk,70);assert.equal(rows.s6.differenceCzk,null);
 assert.deepEqual(readHistoricalSaleScenarios(db,"1900-01-01"),{truncated:false,rows:[]});
});
test("sale history is deterministically bounded to newest 100 rows",t=>{
 const db=fixture(t),insert=db.prepare("INSERT INTO transactions VALUES (?,'a','sell','2025-01-01',1,20)");
 for(let i=0;i<120;i++)insert.run("extra"+String(i).padStart(3,"0"));
 const result=readHistoricalSaleScenarios(db,"2026-01-02");
 assert.equal(result.truncated,true);assert.equal(result.rows.length,100);
 assert.equal(result.rows[0].id,"s6");
});
