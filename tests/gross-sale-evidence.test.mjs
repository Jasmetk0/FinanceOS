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
