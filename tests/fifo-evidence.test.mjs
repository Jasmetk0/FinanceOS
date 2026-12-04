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
 CREATE TABLE transactions(id TEXT PRIMARY KEY,account_id TEXT,asset_id TEXT,kind TEXT,occurred_at TEXT,quantity REAL,amount_czk REAL,provider TEXT DEFAULT 'trading212',raw_json TEXT);
 INSERT INTO accounts VALUES ('a','A','brokerage'),('b','B','crypto');
 INSERT INTO assets VALUES ('x','X','stock'),('c','C','crypto');
 INSERT INTO transactions(id,account_id,asset_id,kind,occurred_at,quantity,amount_czk) VALUES ('b','a','x','buy','2025-01-01',2,-100),('s','a','x','sell','2026-01-01',1,80),('div','a','x','dividend','2026-01-02',1,10),('future','a','x','transfer','2026-12-02',1,0),('crypto','a','c','sell','2026-01-01',1,100),('other','b','x','sell','2026-01-01',1,100);`);
 const result=readFifoEvidence(db,2026,"2026-12-01");assert.equal(result.saleCount,1);assert.equal(result.sales[0].differenceCzk,30);
});

test("decimal FIFO matches 0.3 to 0.1+0.2 exactly without dust or invented units",()=>{
 const rows=[event("b","buy","2025-01-01",0.3,-300),event("s1","sell","2026-01-01",0.1,120),event("s2","sell","2026-02-01",0.2,240),event("s3","sell","2026-03-01",1e-18,1)];
 const result=build(rows);
 assert.equal(result.matchedCount,2);assert.equal(result.blockedCount,1);
 assert.equal(result.sales.find(s=>s.id==="s2").matches.length,1);
 assert.equal(result.sales.find(s=>s.id==="s2").matches[0].quantity,0.2);
 assert.ok(Math.abs(result.annual.matchedCostsCzk-300)<1e-10);
 assert.ok(Math.abs(result.annual.netDifferenceCzk-60)<1e-10);
});
test("annual evidence uses all sales before presentation caps, separates missing and signed differences",()=>{
 const rows=Array.from({length:105},(_,i)=>[
  event("b"+i,"buy","2025-01-01",1,-100,{assetId:"asset"+i}),
  event("s"+i,"sell","2026-01-01",1,i===0?50:150,{assetId:"asset"+i})
 ]).flat();
 rows.push(event("unknown","sell","2026-01-02",1,null,{assetId:"missing"}));
 const result=build(rows);
 assert.equal(result.saleCount,106);assert.equal(result.sales.length,100);assert.equal(result.truncated,true);
 assert.equal(result.annual.knownSaleProceedsCount,105);assert.equal(result.annual.missingSaleProceedsCount,1);
 assert.equal(result.annual.matchedCostsCzk,10500);assert.equal(result.annual.positiveDifferencesCzk,5200);
 assert.equal(result.annual.negativeDifferencesCzk,-50);assert.equal(result.annual.netDifferenceCzk,5150);
 assert.equal(build([]).annual.netDifferenceCzk,null);
});
test("holding duration includes all lots beyond detail limit and leap-day calendar",()=>{
 const rows=Array.from({length:21},(_,i)=>event("b"+i,"buy","2024-02-"+String(i+1).padStart(2,"0"),1,-10));
 rows.push(event("s","sell","2026-03-01",21,210));
 const sale=build(rows).sales[0];
 assert.equal(sale.matchCount,21);assert.equal(sale.matches.length,20);
 assert.equal(sale.minHoldingDays,(Date.parse("2026-03-01")-Date.parse("2024-02-21"))/86400000);
 assert.equal(sale.maxHoldingDays,(Date.parse("2026-03-01")-Date.parse("2024-02-01"))/86400000);
 assert.equal(sale.matches[0].holdingDays,sale.maxHoldingDays);
 assert.equal(build(rows).annual.netDifferenceCzk,0);
});

test("anniversary counts cover all lots beyond detail cap; blocked sale has no anniversary evidence",()=>{
 const rows=Array.from({length:21},(_,i)=>event("b"+i,"buy","2023-01-"+String(i+1).padStart(2,"0"),1,-10));
 rows.push(event("s","sell","2026-01-20",21,210));
 const sale=build(rows).sales[0];
 assert.deepEqual(sale.anniversaryCounts,{before:1,boundary:1,after:19,unknown:0});
 assert.equal(sale.matches.length,20);
 const blocked=build([event("b","buy","2023-01-01",1,-10),event("s","sell","2026-01-20",2,20)]).sales[0];
 assert.deepEqual(blocked.anniversaryCounts,{before:0,boundary:0,after:0,unknown:0});
});

test("undated events veto affected inventory without appearing in any year or contaminating independent groups",()=>{
 const buy=event("b","buy","2025-01-01",2,-100),sale=event("s","sell","2026-01-01",1,100);
 const other=[{...buy,id:"by",assetId:"y"},{...sale,id:"sy",assetId:"y"}];
 for(const invalid of ["2026-02-30","9999-99-99","2026-01-01T24:00:00Z","2026-01-01junk","null"]){
   const bad=event("bad","buy",invalid,1,-1);
   const result=build([buy,sale,bad,...other]);
   assert.equal(result.unassignedDateCount,1);assert.equal(result.unassignedSaleCount,0);
   assert.equal(result.sales.find(s=>s.id==="s").reason,"Neplatný čas");
   assert.equal(result.sales.find(s=>s.id==="s").differenceCzk,null);
   assert.equal(result.sales.find(s=>s.id==="sy").differenceCzk,50);
   assert.equal(result.annual.netDifferenceCzk,50);
 }
 const undatedSale=event("bad-sale","sell","2026-02-30",1,999);
 const result=build([buy,sale,undatedSale,{...undatedSale,kind:"adjustment"}]);
 assert.equal(result.saleCount,1);assert.equal(result.unassignedDateCount,1);assert.equal(result.unassignedSaleCount,1);
 assert.equal(result.annual.knownSaleProceedsCzk,100);assert.equal(result.annual.netDifferenceCzk,null);
 assert.equal(build([buy,sale,event("unknown","transfer","9999-99-99",1,null,{assetId:null}),...other]).blockedCount,2);
 const local=build([buy,{...sale,occurredAt:"2026-01-01T12:00:00"}]);
 assert.equal(local.saleCount,1);assert.equal(local.unassignedDateCount,0);assert.equal(local.blockedCount,1);
});
test("SQLite retains null and malformed future-looking dates, but excludes valid future events",t=>{
 const db=new DatabaseSync(":memory:");t.after(()=>db.close());
 db.exec("CREATE TABLE accounts(id TEXT PRIMARY KEY,name TEXT,type TEXT); CREATE TABLE assets(id TEXT PRIMARY KEY,symbol TEXT,asset_class TEXT); CREATE TABLE transactions(id TEXT PRIMARY KEY,account_id TEXT,asset_id TEXT,kind TEXT,occurred_at TEXT,quantity REAL,amount_czk REAL,provider TEXT,raw_json TEXT); INSERT INTO accounts VALUES ('a','A','brokerage'); INSERT INTO assets VALUES ('x','X','stock');");
 const add=db.prepare("INSERT INTO transactions VALUES (?,'a','x',?,?,?,?,'manual',NULL)");
 add.run("b","buy","2025-01-01",2,-100);add.run("s","sell","2026-01-01",1,100);
 add.run("future","transfer","2026-12-02",1,null);
 assert.equal(readFifoEvidence(db,2026,"2026-12-01").matchedCount,1);
 add.run("bad","buy","9999-99-99",1,-1);add.run("unknown","sell",null,1,999);
 const result=readFifoEvidence(db,2026,"2026-12-01");
 assert.equal(result.unassignedDateCount,2);assert.equal(result.unassignedSaleCount,1);
 assert.equal(result.saleCount,1);assert.equal(result.blockedCount,1);assert.equal(result.annual.netDifferenceCzk,null);
 assert.equal(db.prepare("SELECT COUNT(*) AS n FROM transactions").get().n,5);
});
