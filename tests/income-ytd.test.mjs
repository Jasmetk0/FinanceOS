import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {incomeYtdWindows,compareIncomeYtd} from "../lib/shared/income-ytd.ts";
import {readIncomeWindows} from "../lib/server/monthly-income-evidence.ts";
test("YTD windows align calendar day, leap-day clamps and January boundary",()=>{
 assert.deepEqual(incomeYtdWindows("2026-12-01"),[{period:"previous",from:"2025-01-01",through:"2025-12-01"},{period:"current",from:"2026-01-01",through:"2026-12-01"}]);
 assert.equal(incomeYtdWindows("2024-02-29")[0].through,"2023-02-28");
 assert.equal(incomeYtdWindows("2026-01-01")[0].through,"2025-01-01");
 assert.throws(()=>incomeYtdWindows("2026-02-30"),RangeError);
});
test("one SQL statement reads aligned windows and preserves signed corrections",t=>{
 const db=new DatabaseSync(":memory:");t.after(()=>db.close());
 db.exec(`CREATE TABLE accounts(id TEXT PRIMARY KEY,type TEXT);
 CREATE TABLE transactions(account_id TEXT,provider TEXT,kind TEXT,category TEXT,occurred_at TEXT,amount_czk REAL);
 INSERT INTO accounts VALUES ('a','brokerage'),('b','p2p');
 INSERT INTO transactions VALUES ('a','broker','dividend',NULL,'2025-01-01',100),('a','broker','dividend',NULL,'2025-12-02',999),('a','broker','dividend',NULL,'2026-01-01',160),('a','broker','dividend',NULL,'2026-12-01',-10),('a','broker','dividend',NULL,'2026-12-02',999),('b','p2p','interest',NULL,'2025-01-01',50),('b','p2p','interest',NULL,'2026-01-01',NULL);`);
 let calls=0;
 const rows=readIncomeWindows({function(...args){return db.function(...args);},prepare(sql){calls++;return db.prepare(sql);}},incomeYtdWindows("2026-12-01"));
 assert.equal(calls,1);
 const [dividend,interest]=compareIncomeYtd(rows,null);
 assert.equal(dividend.previous.valueCzk,100);assert.equal(dividend.current.valueCzk,150);assert.equal(dividend.deltaCzk,50);assert.equal(dividend.growthPct,50);
 assert.equal(interest.current.valueCzk,null);assert.equal(interest.deltaCzk,null);
});
test("unknown, zero baseline, missing amounts, changed providers and negative amounts",()=>{
 const row=(period,knownCzk,provider="a",missingCount=0)=>({period,month:period==="previous"?"2025-01":"2026-01",provider,bucket:"dividend",knownCzk,knownCount:1,missingCount});
 const c=(rows,provider=null)=>compareIncomeYtd(rows,provider)[0];
 assert.equal(c([row("current",100)]).deltaCzk,null);
 assert.equal(c([row("previous",0),row("current",100)]).growthPct,null);
 assert.equal(c([row("previous",100),row("current",0)]).growthPct,-100);
 assert.equal(c([row("previous",100),row("current",-20)]).growthPct,null);
 assert.equal(c([row("previous",100),row("current",120,"a",1)]).deltaCzk,null);
 assert.equal(c([row("previous",100),row("current",120,"b")]).deltaCzk,null);
 assert.equal(c([row("previous",100),row("current",120),row("previous",50,"b")],"a").deltaCzk,20);
});

test("unknown dates suppress comparison only for affected selected provider and income bucket",()=>{
 const rows=["dividend","interest"].flatMap(bucket=>["previous","current"].map(period=>({period,month:period==="previous"?"2025-01":"2026-01",provider:"a",bucket,knownCzk:period==="previous"?100:120,knownCount:1,missingCount:0})));
 const unknown=[{provider:"a",bucket:"dividend",count:2},{provider:"b",bucket:"interest",count:1}];
 const all=compareIncomeYtd(rows,null,unknown);
 assert.deepEqual(all.map(r=>[r.deltaCzk,r.growthPct,r.unassignedDateCount]),[[null,null,2],[null,null,1]]);
 assert.equal(compareIncomeYtd(rows,"a",unknown)[1].deltaCzk,20);
});
