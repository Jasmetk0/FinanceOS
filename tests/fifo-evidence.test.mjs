import test from "node:test";
import assert from "node:assert/strict";
import {buildFifoEvidence} from "../lib/shared/fifo-evidence.ts";
import {readFifoEvidence} from "../lib/server/fifo-evidence.ts";
import {DatabaseSync} from "node:sqlite";
const event=(id,kind,occurredAt,quantity,amountCzk,extra={})=>({id,kind,occurredAt,quantity,amountCzk,accountId:"a",accountName:"A",assetId:"x",symbol:"X",...extra});
const build=rows=>buildFifoEvidence(rows,2026,"2026-12-01");
test("FIFO consumes prior-year sales and partial lots, never future buys",()=>{
 const rows=[event("b1","buy","2024-01-01",10,-1000),event("s0","sell","2025-01-01",4,600),event("b2","buy","2025-02-01",5,-1000),event("s1","sell","2026-01-01",8,1600),event("s2","sell","2026-02-01",3,750),event("b3","buy","2026-12-02",100,-100)];
 const r=build(rows);assert.equal(r.saleCount,2);assert.equal(r.matchedCount,2);
 const s=r.sales.find(s=>s.id==="s1");assert.equal(s.matchedCostCzk,1000);assert.equal(s.differenceCzk,600);assert.deepEqual(s.matches.map(m=>m.quantity),[6,2]);
 assert.equal(r.sales.find(s=>s.id==="s2").matchedCostCzk,600);
});
test("blocks account or identity mixing, missing units, transfers and ambiguous times",()=>{
 const b=event("b","buy","2025-01-01",2,-100),s=event("s","sell","2026-01-01",1,100);
 for(const rows of [[b,{...s,accountId:"b"}],[b,{...s,assetId:"y"}],[{...b,quantity:null},s],[b,event("t","transfer","2025-03-01",1,null),s],[b,{...s,occurredAt:b.occurredAt},event("later","sell","2026-03-01",1,100)],[b,{...s,assetId:null}]]){
   const r=build(rows);assert.equal(r.blockedCount,1);assert.equal(r.sales[0].differenceCzk,null);
 }
 assert.equal(build([b,{...s,quantity:3},event("later","buy","2026-02-01",5,-100)]).sales[0].status,"blocked");
 assert.equal(build([{...b,amountCzk:null},s]).sales[0].status,"missing_amount");
});
test("SQLite reader excludes other asset classes and future rows, preserves account identity",t=>{
 const db=new DatabaseSync(":memory:");t.after(()=>db.close());
 db.exec(`CREATE TABLE accounts(id TEXT PRIMARY KEY,name TEXT,type TEXT);
 CREATE TABLE assets(id TEXT PRIMARY KEY,symbol TEXT,asset_class TEXT);
 CREATE TABLE transactions(id TEXT PRIMARY KEY,account_id TEXT,asset_id TEXT,kind TEXT,occurred_at TEXT,quantity REAL,amount_czk REAL);
 INSERT INTO accounts VALUES ('a','A','brokerage'),('b','B','crypto');
 INSERT INTO assets VALUES ('x','X','stock'),('c','C','crypto');
 INSERT INTO transactions VALUES ('b','a','x','buy','2025-01-01',2,-100),('s','a','x','sell','2026-01-01',1,80),('div','a','x','dividend','2026-01-02',1,10),('future','a','x','transfer','2026-12-02',1,0),('crypto','a','c','sell','2026-01-01',1,100),('other','b','x','sell','2026-01-01',1,100);`);
 const result=readFifoEvidence(db,2026,"2026-12-01");assert.equal(result.saleCount,1);assert.equal(result.sales[0].differenceCzk,30);
});
