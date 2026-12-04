import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readAnnualReports} from "../lib/server/annual-report-evidence.ts";
import {recordedReportDay} from "../lib/shared/recorded-report-day.ts";
import {readMonthlyIncomeEvidence} from "../lib/server/monthly-income-evidence.ts";
function fixture(t){
 const db=new DatabaseSync(":memory:");t.after(()=>db.close());
 db.exec(`CREATE TABLE accounts(id TEXT PRIMARY KEY,type TEXT);
 CREATE TABLE transactions(account_id TEXT,provider TEXT,kind TEXT,occurred_at TEXT,amount_czk REAL,quantity REAL,category TEXT);
 INSERT INTO accounts VALUES ('a','p2p'),('b','crypto'),('c','brokerage');`);
 return {db,add:(provider,kind,amount,category=null,quantity=null)=>db.prepare("INSERT INTO transactions VALUES (?,?,?,'2026-01-01',?,?,?)").run(provider==="investown"?"a":provider==="kraken"?"b":"c",provider,kind,amount,quantity,category)};
}
test("annual and monthly signed income agree on identical investment scope, missing not zero",t=>{
 const {db,add}=fixture(t);
 add("trading212","dividend",100);add("trading212","dividend",-20);add("trading212","dividend",null);
 add("trading212","fee",-15,"withholding_tax");add("trading212","fee",3,"withholding_tax");
 add("investown","interest",200);add("investown","interest",-50);add("investown","interest",Infinity);
 const annual=readAnnualReports(db),monthly=readMonthlyIncomeEvidence(db,"2026-12-01");
 const t212=annual.reports.find(r=>r.provider==="trading212"),investown=annual.reports.find(r=>r.provider==="investown");
 assert.equal(t212.dividendsCzk,80);assert.equal(t212.withholdingTaxCzk,12);assert.equal(t212.missingCzkCount,1);
 assert.equal(investown.interestCzk,150);assert.equal(investown.missingCzkCount,1);
 assert.equal(monthly.rows.find(r=>r.bucket==="dividend").knownCzk,t212.dividendsCzk);
 assert.equal(monthly.rows.find(r=>r.bucket==="withholding").knownCzk,-t212.withholdingTaxCzk);
 assert.equal(monthly.rows.find(r=>r.bucket==="interest").knownCzk,investown.interestCzk);
 assert.equal(annual.totalsByYear[0].missingCzkCount,2);
});
test("Investown principal and reservations are distinct, corrections reverse original bucket",t=>{
 const {db,add}=fixture(t);
 add("investown","transfer",-1000,"Investice",1000);add("investown","transfer",250,"Investice",-250);
 add("investown","transfer",400,"Splacení jistiny",-400);add("investown","transfer",-75,"Splacení jistiny",75);
 add("investown","transfer",-300,"Nabídka ke koupi",300);add("investown","transfer",50,"Nabídka ke koupi",-50);
 add("investown","transfer",100,"Vrácení nabídky",-100);add("investown","transfer",-20,"Vrácení nabídky",20);
 add("kraken","transfer",-5000,"wallet_transfer_out_owned",-2);add("investown","transfer",-80,"unknown",80);
 add("investown","fee",-10);add("investown","fee",3);
 add("investown","deposit",1000);add("investown","deposit",-200);add("investown","withdrawal",-300);add("investown","withdrawal",50);
 const result=readAnnualReports(db),p=result.reports.find(r=>r.provider==="investown");
 assert.equal(p.principalInvestedCzk,750);assert.equal(p.principalReturnedCzk,325);assert.equal(p.offerReservedCzk,250);assert.equal(p.offerReleasedCzk,80);
 assert.equal(p.feesCzk,7);assert.equal(p.depositsCzk,800);assert.equal(p.withdrawalsCzk,250);
 assert.equal(result.reports.find(r=>r.provider==="kraken").principalInvestedCzk,0);
 assert.equal(result.totalsByYear[0].principalInvestedCzk,750);
});

test("recorded report days validate dates without changing the stored year",()=>{
 for(const value of ["2024-02-29","2026-12-31T23:59:59.999-05:00","2026-01-01 09:00:00","2026-01-01T10:00","2026-01-01T00:01:00+02:00"])
  assert.equal(recordedReportDay(value),value.slice(0,10));
 for(const value of [null,2026,"2026","2026-02-30","2026-02-29","2026-00-01","2026-01-01T24:00:00Z","2026-01-01T10:60:00","2026-01-01junk","2026-01-01\n","1899-12-31","2026-01-01Tgarbage"])
  assert.equal(recordedReportDay(value),null,String(value));
});
test("annual evidence counts invalid dates separately without assigning amounts to any year",t=>{
 const {db}=fixture(t);
 const insert=db.prepare("INSERT INTO transactions VALUES ('c',?,'dividend',?,?,NULL,NULL)");
 insert.run("trading212","2026-12-31T23:59:59-05:00",50);
 insert.run("trading212","2027-01-01T00:00:00+02:00",60);
 insert.run("trading212","2026-02-30",700);
 insert.run("trading212","2026",800);
 insert.run("kraken","unknown",900);
 insert.run("investown",null,1000);
 const result=readAnnualReports(db);
 assert.deepEqual(result.years,[2027,2026]);
 assert.deepEqual(result.reports.map(row=>[row.year,row.dividendsCzk,row.transactionCount]),[[2027,60,1],[2026,50,1]]);
 assert.equal(result.unassignedDateCount,4);
 assert.deepEqual(result.unassignedDatesByProvider,[{provider:"investown",count:1},{provider:"kraken",count:1},{provider:"trading212",count:2}]);
 assert.equal(db.prepare("SELECT COUNT(*) AS n FROM transactions").get().n,6);
});

test("annual cursor preserves exact materialized results and one ordered read",t=>{
 const {db,add}=fixture(t);
 db.exec("BEGIN");
 for(let i=0;i<4096;i++)add(["trading212","investown","kraken","mintos"][i%4],["buy","sell","dividend","interest","fee","transfer","deposit","withdrawal"][i%8],i%17===0?null:i%2===0?i/100:-i/100,i%8===5?"Investice":null);
 db.exec("COMMIT");
 db.exec("UPDATE transactions SET occurred_at='2024-02-29' WHERE rowid%3=0; UPDATE transactions SET occurred_at='9999-99-99' WHERE rowid%19=0;");
 const queries=[];
 const materialized={prepare(sql){queries.push(sql);return {iterate(){return db.prepare(sql).all()[Symbol.iterator]();}};}};
 const expected=readAnnualReports(materialized);
 const streamed={prepare(sql){queries.push(sql);return {iterate(){return db.prepare(sql).iterate();},all(){throw Error("Unexpected materialization");}};}};
 assert.deepEqual(readAnnualReports(streamed),expected);
 assert.equal(queries.length,2);assert.equal(queries[0],queries[1]);assert.match(queries[0],/ORDER BY occurred_at ASC/);
 assert.equal(expected.reports.reduce((sum,row)=>sum+row.transactionCount,0)+expected.unassignedDateCount,4096);
 assert.equal(db.prepare("SELECT COUNT(*) AS n FROM transactions").get().n,4096);
});
