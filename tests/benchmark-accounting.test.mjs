import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readAccountingOracle,assertAnnualCsv,CSV_COLUMNS} from "../scripts/benchmark-accounting.mjs";
test("independent oracle derives known capital and CSV from fixture, rejects wrong export",t=>{
 const db=new DatabaseSync(":memory:");t.after(()=>db.close());
 db.exec(`CREATE TABLE accounts(id TEXT,provider TEXT,type TEXT,total_value_czk REAL);
 CREATE TABLE transactions(id TEXT,provider TEXT,currency TEXT,kind TEXT,occurred_at TEXT,amount_czk REAL,asset_id TEXT);
 INSERT INTO accounts VALUES ('bench-account-0','trading212','brokerage',1000);
 INSERT INTO transactions VALUES
 ('bench-tx-0','trading212','CZK','deposit','2026-01-01',500,NULL),
 ('bench-tx-1','trading212','CZK','withdrawal','2026-01-01',-100,NULL),
 ('bench-tx-2','trading212','CZK','dividend','2026-01-02',20,'bench-asset-2'),
 ('bench-tx-3','trading212','CZK','buy','2026-01-03',-50,'bench-asset-4');`);
 const o=readAccountingOracle(db);
 assert.equal(o.net,400);assert.equal(o.profit,600);assert.equal(o.dividends,20);
 const csv=CSV_COLUMNS.join(";")+"\r\n2026;trading212;0;20;0;0;0;50;0;0;500;100;0;0;0;0;4;0";
 assertAnnualCsv("\uFEFF"+csv,o);assert.throws(()=>assertAnnualCsv(csv.replace(";500;",";501;"),o));
 db.exec("UPDATE transactions SET amount_czk=NULL WHERE id='bench-tx-0'");
 const partial=readAccountingOracle(db);assert.equal(partial.net,-100);assert.equal(partial.missing,1);
 assert.throws(()=>assertAnnualCsv(csv,partial));
 db.exec("UPDATE transactions SET id='actual' WHERE id='bench-tx-0'");
 assert.throws(()=>readAccountingOracle(db));
});
