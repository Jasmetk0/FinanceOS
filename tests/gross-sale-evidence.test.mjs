import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {extractGrossCandidate,summarizeGrossSales} from "../lib/shared/gross-sale-evidence.ts";
import {readGrossSales} from "../lib/server/gross-sale-evidence.ts";
import {readFifoEvidence} from "../lib/server/fifo-evidence.ts";
const raw=(id=1,currency="USD",type="TRADE")=>JSON.stringify({order:{side:"SELL",status:"FILLED",instrument:{currency}},fill:{id,type,quantity:-2,price:50,filledAt:"2026-01-01T10:00:00Z",walletImpact:{currency:"CZK",netValue:2200}}});
const row=(extra={})=>({id:"s",accountId:"a",provider:"trading212",assetId:"x",symbol:"X",date:"2026-01-01",quantity:2,raw:raw(),...extra});
test("explicit trade notional ignores wallet amount and keeps native currency",()=>{
 assert.deepEqual(extractGrossCandidate(row()).candidate,{fillId:"1",currency:"USD",quantity:2,price:50,amount:100});
 for(const filledAt of ["2026-01-01T24:00:00Z","2026-01-01junk","2026-01-01T10:00:00+99:00","2026-01-02T00:00:00Z"]){const payload=JSON.parse(raw());payload.fill.filledAt=filledAt;assert.equal(extractGrossCandidate(row({raw:JSON.stringify(payload)})).reason,"inconsistent_fill");}
 const boundary=JSON.parse(raw());boundary.fill.filledAt="2026-01-01T00:01:00+02:00";assert.equal(extractGrossCandidate(row({raw:JSON.stringify(boundary)})).candidate.amount,100);
 for(const r of [row({raw:null}),row({quantity:3}),row({raw:raw(1,"USD","STOCK_SPLIT")}),row({raw:raw(1,"GBX")}),row({provider:"other"}),row({assetId:null})])assert.equal(extractGrossCandidate(r).candidate,null);
});
test("aggregate all rows before cap, no mixed currency totals, duplicate IDs excluded",()=>{
 const rows=Array.from({length:105},(_,i)=>row({id:String(i),raw:raw(i+1,i%2?"CZK":"USD")}));
 rows.push(row({id:"duplicate",raw:raw(1),quantity:3}));
 const result=summarizeGrossSales(rows);
 assert.equal(result.saleCount,106);assert.equal(result.candidateCount,104);assert.equal(result.details.length,100);
 assert.equal(result.reasons.duplicate_fill,1);assert.equal(result.unresolvedCount,2);
 assert.deepEqual(result.currencies,[{currency:"CZK",count:52,amount:5200},{currency:"USD",count:52,amount:5200}]);
});
test("SQL cutoff and corporate action veto in FIFO preserve sale counts",t=>{
 const db=new DatabaseSync(":memory:");t.after(()=>db.close());
 db.exec(`CREATE TABLE accounts(id TEXT PRIMARY KEY,name TEXT,type TEXT);
 CREATE TABLE assets(id TEXT PRIMARY KEY,symbol TEXT,asset_class TEXT);
 CREATE TABLE transactions(id TEXT PRIMARY KEY,account_id TEXT,asset_id TEXT,kind TEXT,occurred_at TEXT,quantity REAL,amount_czk REAL,provider TEXT,raw_json TEXT);
 INSERT INTO accounts VALUES ('a','A','brokerage');INSERT INTO assets VALUES ('x','X','stock');`);
 const insert=db.prepare("INSERT INTO transactions VALUES (?,'a','x',?,?,?,?, 'trading212',?)");
 insert.run("b","buy","2025-01-01",10,-1000,null);
 insert.run("s","sell","2026-01-01",2,2200,raw(1,"USD","STOCK_SPLIT"));
 insert.run("future","sell","2026-12-02",2,2200,raw(2));
 const result=readGrossSales(db,2026,"2026-12-01");assert.equal(result.saleCount,1);assert.equal(result.candidateCount,0);
 const fifo=readFifoEvidence(db,2026,"2026-12-01");assert.equal(fifo.saleCount,1);assert.equal(fifo.blockedCount,1);
});

test("gross sale reports exclude invalid dates from all years and retain separate provider counts",t=>{
 const db=new DatabaseSync(":memory:");t.after(()=>db.close());
 db.exec("CREATE TABLE accounts(id TEXT PRIMARY KEY,type TEXT); CREATE TABLE assets(id TEXT PRIMARY KEY,symbol TEXT,asset_class TEXT); CREATE TABLE transactions(id TEXT PRIMARY KEY,account_id TEXT,asset_id TEXT,kind TEXT,occurred_at TEXT,quantity REAL,provider TEXT,raw_json TEXT); INSERT INTO accounts VALUES ('a','brokerage'),('b','crypto'); INSERT INTO assets VALUES ('x','X','stock'),('c','C','crypto');");
 const add=db.prepare("INSERT INTO transactions VALUES (?,?,?,?,?,?,?,?)");
 add.run("valid","a","x","sell","2026-01-01T00:01:00+02:00",2,"trading212",raw());
 add.run("bad","a","x","sell","2026-02-30",2,"trading212",raw(2));
 add.run("bad-time","a",null,"sell","2026-01-01junk",2,"manual",null);
 add.run("unknown","a","x","sell",null,2,"trading212",null);
 add.run("excluded-asset","a","c","sell","bad",2,"trading212",null);
 add.run("excluded-account","b","x","sell","bad",2,"manual",null);
 add.run("excluded-buy","a","x","buy","bad",2,"manual",null);
 add.run("future","a","x","sell","2026-12-02",2,"manual",null);
 const result=readGrossSales(db,2026,"2026-12-01",true);
 assert.equal(result.saleCount,1);assert.equal(result.candidateCount,1);
 assert.deepEqual(result.currencies,[{currency:"USD",count:1,amount:100}]);
 assert.equal(result.unassignedDateCount,3);
 assert.deepEqual(result.unassignedDatesByProvider,[{provider:"manual",count:1},{provider:"trading212",count:2}]);
 const prior=readGrossSales(db,2025,"2025-12-31",true);
 assert.equal(prior.saleCount,0);assert.equal(prior.unassignedDateCount,3);
 assert.equal(db.prepare("SELECT COUNT(*) AS n FROM transactions").get().n,8);
});

test("gross candidates reject all-date duplicate fill identities within account and provider, including undated and future rows",t=>{
 const db=new DatabaseSync(":memory:");t.after(()=>db.close());
 db.exec("CREATE TABLE accounts(id TEXT PRIMARY KEY,type TEXT); CREATE TABLE assets(id TEXT PRIMARY KEY,symbol TEXT,asset_class TEXT); CREATE TABLE transactions(id TEXT PRIMARY KEY,account_id TEXT,asset_id TEXT,kind TEXT,occurred_at TEXT,quantity REAL,provider TEXT,raw_json TEXT); INSERT INTO accounts VALUES ('a','brokerage'),('b','brokerage'),('c','crypto'); INSERT INTO assets VALUES ('x','X','stock'),('y','Y','etf'),('coin','C','crypto');");
 const add=db.prepare("INSERT INTO transactions VALUES (?,?,?,?,?,?,?,?)");
 for(let i=1;i<=5;i++)add.run("sale-"+i,"a","x","sell","2026-01-01",2,"trading212",raw(i));
 add.run("undated","a",null,"sell","2026-02-30",null,"trading212",raw("1"));
 add.run("prior","a","y","sell","2025-01-01",2,"trading212",raw(2));
 add.run("future","a","x","sell","2027-01-01",2,"trading212",raw(3));
 add.run("other-account","b","x","sell","2025-01-01",2,"trading212",raw(4));
 add.run("other-provider","a","x","sell","2025-01-01",2,"manual",raw(4));
 add.run("other-asset-class","a","coin","sell","2025-01-01",2,"trading212",raw(5));
 add.run("other-account-type","c","x","sell","2025-01-01",2,"trading212",raw(5));
 add.run("other-kind","a","x","buy","2025-01-01",2,"trading212",raw(5));
 const before=db.prepare("SELECT * FROM transactions ORDER BY id").all();
 const result=readGrossSales(db,2026,"2026-12-01",true);
 assert.equal(result.saleCount,5);assert.equal(result.candidateCount,2);
 assert.equal(result.unassignedDateCount,1);assert.equal(result.reasons.duplicate_fill,3);
 assert.deepEqual(result.currencies,[{currency:"USD",count:2,amount:200}]);
 assert.deepEqual(result.details.filter(d=>d.reason==="duplicate_fill").map(d=>d.id),["sale-1","sale-2","sale-3"]);
 assert.deepEqual(result.details.filter(d=>d.candidate).map(d=>d.id),["sale-4","sale-5"]);
 assert.deepEqual(readGrossSales(db,2026,"2026-12-01").details,result.details);
 assert.deepEqual(db.prepare("SELECT * FROM transactions ORDER BY id").all(),before);
});
