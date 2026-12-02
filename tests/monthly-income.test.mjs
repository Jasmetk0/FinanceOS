import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readMonthlyIncomeEvidence} from "../lib/server/monthly-income-evidence.ts";
import {summarizeMonthlyIncome,knownIncomeAmount} from "../lib/shared/monthly-income.ts";
test("signed dividend corrections, separate taxes and rewards, missing amounts and calendar boundaries",t=>{
 const db=new DatabaseSync(":memory:");t.after(()=>db.close());
 db.exec(`CREATE TABLE accounts(id TEXT PRIMARY KEY,type TEXT);
 CREATE TABLE transactions(account_id TEXT,provider TEXT,kind TEXT,category TEXT,occurred_at TEXT,amount_czk REAL);
 INSERT INTO accounts VALUES ('a','brokerage'),('b','p2p'),('c','cash');
 INSERT INTO transactions VALUES ('a','broker','dividend',NULL,'2026-01-01',100),('a','broker','dividend',NULL,'2026-01-02',-20),('a','broker','dividend',NULL,'2026-01-03',NULL),('a','broker','fee','withholding_tax','2026-01-02',-15),('a','broker','income','card_cashback','2026-01-02',7),('b','p2p','interest',NULL,'2026-01-03',50),('b','p2p','transfer','principal','2026-01-03',10000),('a','broker','deposit',NULL,'2026-01-03',10000),('a','broker','income','other','2026-01-03',10000),('c','manual','interest',NULL,'2026-01-03',10000),('a','broker','dividend',NULL,'2026-12-02',10000),('a','broker','dividend',NULL,'2025-12-31',10000);`);
 let calls=0;
 const data=readMonthlyIncomeEvidence({function(...args){return db.function(...args);},prepare(sql){calls++;return db.prepare(sql);}},"2026-12-01");
 assert.equal(calls,1);assert.equal(data.months.length,12);assert.equal(data.months[0],"2026-01");assert.equal(data.months.at(-1),"2026-12");
 const all=summarizeMonthlyIncome(data.months,data.rows,null);
 assert.deepEqual(all.totals.dividend,{knownCzk:80,knownCount:2,missingCount:1});
 assert.equal(knownIncomeAmount(all.totals.interest),50);
 assert.equal(knownIncomeAmount(all.totals.withholding),-15);
 assert.equal(knownIncomeAmount(all.totals.reward),7);
 assert.equal(knownIncomeAmount(all.months[1].amounts.dividend),null);
 assert.equal(knownIncomeAmount(summarizeMonthlyIncome(data.months,data.rows,"p2p").totals.dividend),null);
});
test("genuine known zero is distinct from absent or missing-only evidence",()=>{
 const data=summarizeMonthlyIncome(["2026-01"],[{month:"2026-01",provider:"a",bucket:"dividend",knownCzk:0,knownCount:2,missingCount:0},{month:"2026-01",provider:"a",bucket:"interest",knownCzk:0,knownCount:0,missingCount:1}],null);
 assert.equal(knownIncomeAmount(data.totals.dividend),0);
 assert.equal(knownIncomeAmount(data.totals.interest),null);
});

test("monthly income excludes invalid dates and reports undated evidence by provider and bucket",t=>{
 const db=new DatabaseSync(":memory:");t.after(()=>db.close());
 db.exec("CREATE TABLE accounts(id TEXT PRIMARY KEY,type TEXT); CREATE TABLE transactions(account_id TEXT,provider TEXT,kind TEXT,category TEXT,occurred_at TEXT,amount_czk REAL); INSERT INTO accounts VALUES ('a','brokerage'),('b','cash');");
 db.exec("INSERT INTO transactions VALUES ('a','broker','dividend',NULL,'2026-02-28T23:59:59-05:00',100),('a','broker','dividend',NULL,'2026-02-30',999),('a','broker','interest',NULL,'2026-01-01junk',500),('a','other','income','card_cashback',NULL,40),('b','manual','interest',NULL,'bad',999),('a','broker','income','other','bad',999),('a','broker','dividend',NULL,'2025-01-01',800)");
 const data=readMonthlyIncomeEvidence(db,"2026-12-01");
 assert.equal(summarizeMonthlyIncome(data.months,data.rows,null).totals.dividend.knownCzk,100);
 assert.deepEqual(data.unassignedDates,[{provider:"broker",bucket:"dividend",count:1},{provider:"broker",bucket:"interest",count:1},{provider:"other",bucket:"reward",count:1}]);
});
