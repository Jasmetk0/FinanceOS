import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {ACCOUNTS,MOVEMENTS,insertMixedMovements,expectedMixed} from "../scripts/benchmark-mixed-accounting.mjs";
import {readAnnualReports} from "../lib/server/annual-report-evidence.ts";
import {readMonthlyIncomeEvidence} from "../lib/server/monthly-income-evidence.ts";
import {readAccountPerformanceFlows} from "../lib/server/account-performance-flows.ts";
import {PORTFOLIO_FLOW_GAP} from "../lib/server/performance-flow-gaps.ts";
function fixture(t){
 const db=new DatabaseSync(":memory:");t.after(()=>db.close());
 db.exec("CREATE TABLE accounts(id TEXT PRIMARY KEY,type TEXT);CREATE TABLE transactions(id TEXT,provider TEXT,account_id TEXT,external_id TEXT,kind TEXT,occurred_at TEXT,currency TEXT,amount REAL,amount_czk REAL,category TEXT,flow_scope TEXT,quantity REAL,transfer_value_czk REAL)");
 for(const [id,,type] of ACCOUNTS)db.prepare("INSERT INTO accounts VALUES (?,?)").run("mixed-"+id,type);
 insertMixedMovements(db,"2026-01-31");return db;
}
test("mixed provider annual and monthly results match independent fixed expectations",t=>{
 const db=fixture(t),expected=expectedMixed("2026-01-31"),annual=readAnnualReports(db);
 assert.equal(annual.reports.length,4);assert.equal(MOVEMENTS.length,34);
 const actual=annual.reports.map(r=>[r.year,r.provider,r.interestCzk,r.dividendsCzk,r.incomeCzk,r.giftsCzk,r.salesCzk,r.purchasesCzk,r.feesCzk,r.withholdingTaxCzk,r.depositsCzk,r.withdrawalsCzk,r.principalInvestedCzk,r.principalReturnedCzk,r.offerReservedCzk,r.offerReleasedCzk,r.transactionCount,r.missingCzkCount].join(";"));
 assert.deepEqual(actual,expected.csvRows);
 const totals=annual.totalsByYear[0];
 assert.equal(totals.depositsCzk,expected.deposits);assert.equal(totals.withdrawalsCzk,expected.withdrawals);
 assert.equal(expected.profit,null,"CFD history is not certified by the Invest account");
 assert.equal(expected.value-expected.net-expected.reward,29000,"known arithmetic is retained without claiming complete performance");
 const rows=readMonthlyIncomeEvidence(db,"2026-01-31").rows;
 const sum=b=>rows.filter(r=>r.bucket===b).reduce((s,r)=>s+r.knownCzk,0);
 assert.equal(sum("dividend"),900);assert.equal(sum("interest"),1200);assert.equal(sum("withholding"),-100);assert.equal(sum("reward"),500);
});
test("missing external value blocks portfolio; missing Invest/CFD transfer only blocks account",t=>{
 const db=fixture(t),count=()=>db.prepare("SELECT COUNT(*) AS n FROM transactions t WHERE "+PORTFOLIO_FLOW_GAP).get().n;
 assert.equal(count(),0);assert.equal(readAccountPerformanceFlows(db).gaps.size,0);
 db.exec("UPDATE transactions SET amount_czk=NULL WHERE id='mixed-kd'");
 assert.equal(count(),1);assert.equal(readAccountPerformanceFlows(db).gaps.get("mixed-kraken").count,1);
 db.exec("UPDATE transactions SET amount_czk=20000 WHERE id='mixed-kd';UPDATE transactions SET amount_czk=NULL WHERE id='mixed-i1'");
 assert.equal(count(),0);assert.equal(readAccountPerformanceFlows(db).gaps.get("mixed-invest").count,1);
});
