import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {incomeCalendarWindow,buildIncomeCalendar} from "../lib/shared/income-calendar.ts";
import {readDailyIncomeEvidence,readDailyIncomeReport,readMonthlyIncomeEvidence} from "../lib/server/monthly-income-evidence.ts";
test("calendar is Monday-first, respects leap days and cutoff",()=>{
 const w=incomeCalendarWindow("2024-02","2024-02-15");
 assert.equal(w.days,29);assert.equal(w.leading,3);assert.equal(w.through,"2024-02-15");
 assert.equal(buildIncomeCalendar(w,[],null).filter(d=>d.future).length,14);
 assert.equal(incomeCalendarWindow("2025-02","2025-12-01").days,28);
 assert.equal(incomeCalendarWindow("2026-13","2026-12-01"),null);
 assert.equal(incomeCalendarWindow("2027-01","2026-12-01"),null);
});
test("daily calendar preserves signed totals, missing vs zero, provider and monthly reconciliation",t=>{
 const db=new DatabaseSync(":memory:");t.after(()=>db.close());
 db.exec(`CREATE TABLE accounts(id TEXT PRIMARY KEY,type TEXT);
 CREATE TABLE transactions(account_id TEXT,provider TEXT,kind TEXT,category TEXT,occurred_at TEXT,amount_czk REAL);
 INSERT INTO accounts VALUES ('a','brokerage'),('b','p2p'),('c','cash');
 INSERT INTO transactions VALUES ('a','broker','dividend',NULL,'2026-12-01',100),('a','broker','dividend',NULL,'2026-12-01T12:00:00Z',-100),('a','broker','dividend',NULL,'2026-12-02',NULL),('b','p2p','interest',NULL,'2026-12-02',50),('a','broker','dividend',NULL,'2026-12-04',999),('a','broker','fee','withholding_tax','2026-12-01',-5),('c','manual','interest',NULL,'2026-12-01',1000);`);
 const w=incomeCalendarWindow("2026-12","2026-12-03");
 const rows=readDailyIncomeEvidence(db,w.from,w.through);
 const monthly=readMonthlyIncomeEvidence(db,"2026-12-03").rows.filter(r=>r.month==="2026-12");
 const days=buildIncomeCalendar(w,rows,null);
 assert.equal(days[0].dividendCzk,0);assert.equal(days[0].count,2);
 assert.equal(days[1].dividendCzk,null);assert.equal(days[1].dividend.missingCount,1);assert.equal(days[1].interestCzk,50);
 assert.equal(days[2].count,0);assert.equal(days[3].future,true);assert.equal(days[3].count,0);
 assert.equal(buildIncomeCalendar(w,rows,"broker")[1].interestCzk,null);
 for(const kind of ["dividend","interest"])for(const key of ["knownCzk","knownCount","missingCount"])
   assert.equal(days.reduce((n,d)=>n+d[kind][key],0),monthly.filter(r=>r.bucket===kind).reduce((n,r)=>n+r[key],0));
});

test("calendar returns only valid days, undated dividend/interest counts are not attributed to a month",t=>{
 const db=new DatabaseSync(":memory:");t.after(()=>db.close());
 db.exec("CREATE TABLE accounts(id TEXT PRIMARY KEY,type TEXT); CREATE TABLE transactions(account_id TEXT,provider TEXT,kind TEXT,category TEXT,occurred_at TEXT,amount_czk REAL); INSERT INTO accounts VALUES ('a','brokerage');");
 db.exec("INSERT INTO transactions VALUES ('a','broker','dividend',NULL,'2026-02-28',100),('a','broker','dividend',NULL,'2026-02-30',999),('a','broker','fee','withholding_tax','bad',-20)");
 const report=readDailyIncomeReport(db,"2026-02-01","2026-02-28");
 assert.equal(report.rows.length,1);assert.equal(report.rows[0].knownCzk,100);
 assert.deepEqual(report.unassignedDates,[{provider:"broker",bucket:"dividend",count:1}]);
});
