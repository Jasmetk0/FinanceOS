import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {summarizeLedgerReportRows} from "../lib/shared/ledger-report-totals.ts";
import {readAnnualReports} from "../lib/server/annual-report-evidence.ts";
const row=(kind,amount_czk,category=null,provider="trading212")=>({kind,amount_czk,category,provider});
test("same instrument and annual scope yield identical totals, including corrections and unknowns",t=>{
 const db=new DatabaseSync(":memory:");t.after(()=>db.close());
 db.exec("CREATE TABLE transactions(provider TEXT,kind TEXT,occurred_at TEXT,amount_czk REAL,quantity REAL,category TEXT)");
 const rows=[row("buy",-100),row("sell",150),row("dividend",30),row("dividend",-5),row("interest",10),row("interest",-2),row("fee",-3),row("fee",-8,"withholding_tax"),row("fee",2,"withholding_tax"),row("dividend",null),row("dividend",0)];
 const put=db.prepare("INSERT INTO transactions VALUES (?,?,'2026-01-01',?,NULL,?)");
 for(const r of rows)put.run(r.provider,r.kind,r.amount_czk,r.category);
 const actual=summarizeLedgerReportRows(rows);
 const {year,provider,...annual}=readAnnualReports(db).reports[0];
 assert.equal(year,2026);assert.equal(provider,"trading212");
 assert.deepEqual(actual,annual);
 assert.equal(actual.dividendsCzk,25);assert.equal(actual.interestCzk,8);
 assert.equal(actual.feesCzk,3);assert.equal(actual.withholdingTaxCzk,6);
 assert.equal(actual.missingCzkCount,1);assert.equal(actual.transactionCount,11);
});
test("principal and reservation corrections remain distinct from crypto movements",()=>{
 const r=summarizeLedgerReportRows([row("transfer",-1000,"Investice","investown"),row("transfer",100,"Investice","investown"),row("transfer",200,"Splacení jistiny","investown"),row("transfer",-300,"Nabídka ke koupi","investown"),row("transfer",-500,null,"kraken"),row("fee",-10,null,"investown"),row("fee",2,null,"investown"),row("dividend",Infinity),row("dividend","100")]);
 assert.equal(r.principalInvestedCzk,900);assert.equal(r.principalReturnedCzk,200);assert.equal(r.offerReservedCzk,300);assert.equal(r.feesCzk,8);assert.equal(r.missingCzkCount,2);
});

test("Mintos statement fee refunds use the same signed convention as Investown",()=>{
 const r=summarizeLedgerReportRows([row("fee",-10,null,"mintos"),row("fee",3,null,"mintos"),row("fee",-5,"withholding_tax","mintos"),row("fee",2,"withholding_tax","mintos")]);
 assert.equal(r.feesCzk,7);assert.equal(r.withholdingTaxCzk,3);
});
