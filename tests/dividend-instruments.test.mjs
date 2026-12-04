import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readDividendInstrumentEvidence} from "../lib/server/dividend-instrument-evidence.ts";
import {readMonthlyIncomeEvidence} from "../lib/server/monthly-income-evidence.ts";
import {summarizeMonthlyIncome} from "../lib/shared/monthly-income.ts";
import {parseDividendInstrumentResponse} from "../lib/shared/income-response.ts";
import {groupDividendInstruments} from "../lib/shared/dividend-instruments.ts";
test("dividend detail reconciles to monthly evidence across IDs, unassigned rows and providers",t=>{
 const db=new DatabaseSync(":memory:");t.after(()=>db.close());
 db.exec(`CREATE TABLE accounts(id TEXT PRIMARY KEY,type TEXT);
 CREATE TABLE assets(id TEXT PRIMARY KEY,symbol TEXT,name TEXT);
 CREATE TABLE transactions(account_id TEXT,provider TEXT,kind TEXT,category TEXT,occurred_at TEXT,amount_czk REAL,asset_id TEXT);
 INSERT INTO accounts VALUES ('a','brokerage'),('b','brokerage'),('c','cash');
 INSERT INTO assets VALUES ('x','SAME','First'),('y','SAME','Second'),('z','ZERO','Zero'),('m','MISSING','Missing');
 INSERT INTO transactions VALUES
 ('a','one','dividend',NULL,'2026-01-01',100,'x'),('b','two','dividend',NULL,'2026-02-01',-20,'x'),
 ('a','one','dividend',NULL,'2026-03-01',30,'y'),('a','one','dividend',NULL,'2026-03-02',NULL,'y'),
 ('a','one','dividend',NULL,'2026-04-01',5,NULL),('a','one','dividend',NULL,'2026-04-02',7,'orphan'),
 ('a','one','dividend',NULL,'2026-04-03',0,'z'),('a','one','dividend',NULL,'2026-04-04',NULL,'m'),
 ('a','one','dividend',NULL,'2025-12-31',1000,'x'),('a','one','dividend',NULL,'2026-12-02',1000,'x'),
 ('a','one','interest',NULL,'2026-03-01',1000,'x'),('c','manual','dividend',NULL,'2026-03-01',1000,'x'),
 ('a','one','dividend',NULL,'2026-02-30',999,'x'),('b','two','dividend',NULL,'2026-02-01junk',888,NULL),('c','manual','dividend',NULL,'invalid',777,'x');`);
 const asOf="2026-12-01",detail=readDividendInstrumentEvidence(db,asOf),monthly=readMonthlyIncomeEvidence(db,asOf);
 assert.deepEqual(parseDividendInstrumentResponse(detail,asOf),detail);
 assert.deepEqual(detail.unassignedDates,[{provider:"one",bucket:"dividend",count:1},{provider:"two",bucket:"dividend",count:1}]);
 assert.deepEqual(detail.unassignedDates,monthly.unassignedDates.filter(r=>r.bucket==="dividend"));
 for(const provider of [null,"one","two","absent"]){
   const groups=groupDividendInstruments(detail.rows,provider),summary=summarizeMonthlyIncome(monthly.months,monthly.rows,provider).totals.dividend;
   for(const field of ["knownCzk","knownCount","missingCount"])assert.equal(groups.reduce((sum,g)=>sum+g[field],0),summary[field]);
 }
 const all=groupDividendInstruments(detail.rows,null);
 assert.deepEqual(all.map(g=>g.assetId),["x","y","z","m",null]);
 assert.equal(all[0].latestDate,"2026-02-01");
 assert.equal(all[0].valueCzk,80);assert.deepEqual(all[0].providers,["one","two"]);
 assert.equal(all[1].missingCount,1);assert.equal(all[2].valueCzk,0);
 assert.equal(all[3].valueCzk,null);assert.equal(all[4].valueCzk,12);
});
