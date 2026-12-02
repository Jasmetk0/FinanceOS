import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readHistoricalInstrumentEvidence} from "../lib/server/historical-instrument-evidence.ts";
import {compareHistoricalConcentration,parseHistoricalConcentration} from "../lib/shared/historical-concentration.ts";
const start="2026-09-30",end="2026-11-30";
const row=(assetId,estimatedValueCzk)=>({assetId,estimatedValueCzk});
test("historical concentration compares only identical positive valued identities",()=>{
 const r=compareHistoricalConcentration(start,end,[row("a",75),row("b",25),row("c",null)],[row("a",50),row("b",50),row("d",null)]);
 assert.equal(r.first.largestPct,75);assert.equal(r.last.largestPct,50);
 assert.equal(r.change.largestPp,-25);assert.equal(r.change.topThreePp,0);
 assert.equal(r.first.hhi,.625);assert.equal(r.last.hhi,.5);assert.equal(r.change.hhi,-.125);
 assert.equal(r.commonValuedCount,2);assert.equal(r.comparable,true);
 assert.deepEqual(parseHistoricalConcentration(JSON.parse(JSON.stringify(r)),start,end),r);
 assert.ok(!JSON.stringify(r).includes("assetId"));
 const changed=compareHistoricalConcentration(start,end,[row("a",75),row("b",25)],[row("a",50),row("c",50)]);
 assert.equal(changed.comparable,false);assert.equal(changed.commonValuedCount,1);
 assert.deepEqual(changed.change,{largestPp:null,topThreePp:null,hhi:null});
 const empty=compareHistoricalConcentration(start,end,[],[row("a",100)]);
 assert.equal(empty.first.largestPct,null);assert.equal(empty.comparable,false);
 assert.throws(()=>compareHistoricalConcentration(start,end,[row("a",1),row("a",2)],[]),RangeError);
});
test("response validation rejects altered changes and extra private fields",()=>{
 const r=compareHistoricalConcentration(start,end,[row("a",75),row("b",25)],[row("a",50),row("b",50)]);
 for(const bad of [{...r,comparable:false},{...r,commonValuedCount:3},{...r,change:{...r.change,largestPp:0}},{...r,first:{...r.first,largestPct:101}},{...r,first:{...r.first,assetId:"private"}},{...r,start:end},{...r,extra:"private"}])assert.throws(()=>parseHistoricalConcentration(bad,start,end),RangeError);
});
test("SQLite evidence uses exact date prices, excludes later buys and never carries prices forward",()=>{
 const db=new DatabaseSync(":memory:");
 try{
  db.exec("CREATE TABLE assets(id TEXT PRIMARY KEY,symbol TEXT,name TEXT,asset_class TEXT);CREATE TABLE transactions(asset_id TEXT,kind TEXT,occurred_at TEXT,quantity REAL,category TEXT,raw_json TEXT);CREATE TABLE asset_prices(asset_id TEXT,price_date TEXT,close_czk REAL);INSERT INTO assets VALUES ('a','A','A','etf'),('b','B','B','stock'),('c','C','C','crypto');INSERT INTO transactions(asset_id,kind,occurred_at,quantity) VALUES ('a','buy','2026-09-01',1),('b','buy','2026-09-01',1),('a','buy','2026-12-01',100),('c','buy','2026-10-01',1);INSERT INTO asset_prices VALUES ('a','2026-09-30',75),('b','2026-09-30',25),('a','2026-11-30',50),('b','2026-11-30',50),('c','2026-11-29',500);");
  const a=readHistoricalInstrumentEvidence(db,start),b=readHistoricalInstrumentEvidence(db,end);
  const r=compareHistoricalConcentration(start,end,a,b);
  assert.equal(r.first.valuedCount,2);assert.equal(r.last.evidenceCount,3);assert.equal(r.last.valuedCount,2);
  assert.equal(r.change.largestPp,-25);
  assert.equal(b.find(x=>x.assetId==="c").estimatedValueCzk,null);
 }finally{db.close();}
});
