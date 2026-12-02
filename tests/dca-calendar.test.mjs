import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {dcaCalendar,dcaCalendarYears,dcaEvidenceYearStatus,normalizeDcaPhases,parseDcaPhases,readDcaPhases,saveDcaPhases} from "../lib/shared/dca-calendar.ts";
import {readDcaEvidence} from "../lib/server/dca-evidence.ts";
const p=(start,amountCzk,frequency="daily",assetId="a")=>({assetId,label:"A",start,frequency,amountCzk});
test("daily calendar preserves prior phase, calendar days and leap year",()=>{
 const phases=[p("2026-01-01",250),p("2027-01-01",260)];
 const a=dcaCalendar(phases,"a",2026,"2026-11-30",[]);
 const b=dcaCalendar(phases,"a",2027,"2026-11-30",[]);
 assert.equal(a.reduce((s,r)=>s+r.plannedCzk,0),91250);
 assert.equal(b.reduce((s,r)=>s+r.plannedCzk,0),94900);
 assert.equal(b.reduce((s,r)=>s+r.dueCzk,0),0);
 assert.equal(dcaCalendar([p("2028-01-01",260)],"a",2028,"2028-02-29",[])[1].plannedCzk,7540);
});
test("mid-month changes, pauses and inclusive as-of do not overlap",()=>{
 const a=dcaCalendar([p("2026-01-10",100),p("2026-01-20",200),p("2026-01-25",0)],"a",2026,"2026-01-22",[]);
 assert.equal(a[0].plannedCzk,2000);assert.equal(a[0].dueCzk,1600);assert.equal(a[1].plannedCzk,0);
});
test("weekly anchors and monthly day 31 clamp without drift",()=>{
 const w=dcaCalendar([p("2026-01-29",100,"weekly")],"a",2026,"2026-02-06",[]);
 assert.deepEqual(w.slice(0,2).map(x=>[x.plannedCzk,x.dueCzk]),[[100,100],[400,100]]);
 const m=dcaCalendar([p("2028-01-31",500,"monthly")],"a",2028,"2028-02-28",[]);
 assert.deepEqual(m.slice(0,3).map(x=>[x.plannedCzk,x.dueCzk]),[[500,500],[500,0],[500,0]]);
});
test("monthly evidence distinguishes no data and missing FX from zero",()=>{
 const a=dcaCalendar([p("2026-01-01",100)],"a",2026,"2026-01-15",[
 {assetId:"a",month:"2026-01",buyCount:2,knownCzk:900,unpricedCount:1},
 {assetId:"a",month:"2026-02",buyCount:1,knownCzk:0,unpricedCount:1},
 {assetId:"b",month:"2026-01",buyCount:1,knownCzk:10000,unpricedCount:0}]);
 assert.equal(a[0].recordedCzk,900);assert.equal(a[0].differenceCzk,-600);
 assert.equal(a[1].recordedCzk,null);assert.equal(a[2].recordedCzk,null);
});
test("normalization rejects bad dates/amounts and replaces same-day phase",()=>{
 assert.deepEqual(normalizeDcaPhases([p("2026-02-30",100),p("2026-01-01",-1),p("2026-01-01",250),p("2026-01-01",260),p("2026-01-02",0)]),[p("2026-01-01",260),p("2026-01-02",0)]);
 assert.deepEqual(parseDcaPhases("bad"),[]);
});
test("SQLite evidence respects exact IDs, UTC month, historical amounts and cutoff",t=>{
 const db=new DatabaseSync(":memory:");t.after(()=>db.close());
 db.exec(`CREATE TABLE assets(id TEXT,symbol TEXT,name TEXT,provider TEXT);
 CREATE TABLE holdings(asset_id TEXT);
 CREATE TABLE transactions(asset_id TEXT,kind TEXT,amount_czk REAL,occurred_at TEXT);
 INSERT INTO assets VALUES ('a','SAME','A','x'),('b','SAME','B','y'),('c','C','C','x');
 INSERT INTO holdings VALUES ('c');
 INSERT INTO transactions VALUES ('a','buy',-250,'2026-01-31T23:30:00Z'),('a','buy',-260,'2026-02-01T00:30:00+01:00'),('a','buy',NULL,'2026-01-15'),('a','sell',300,'2026-01-15'),('b','buy',-100,'2026-02-01'),('a','buy',-999,'2026-03-01'),(NULL,'buy',-50,'2026-01-01'),('a','buy',-50,'invalid');`);
 const data=readDcaEvidence(db,"2026-02-15");
 assert.equal(data.assets.length,3);assert.equal(data.unassignedOrUndatedCount,2);
 assert.deepEqual(data.months,[{assetId:"a",month:"2026-01",buyCount:3,knownCzk:510,unpricedCount:1},{assetId:"b",month:"2026-02",buyCount:1,knownCzk:100,unpricedCount:0}]);
});
test("storage write failure retains session phases",t=>{
 const fake=new EventTarget();fake.localStorage={getItem:()=>null,setItem:()=>{throw Error("quota");}};
 globalThis.window=fake;t.after(()=>delete globalThis.window);
 saveDcaPhases([p("2026-01-01",250)]);assert.deepEqual(parseDcaPhases(readDcaPhases()),[p("2026-01-01",250)]);
 fake.localStorage.setItem=()=>{};saveDcaPhases([]);
});

test("DCA navigation includes saved phases, projection years and current selection without altering evidence",()=>{
 const evidence={asOf:"2026-12-01",firstYear:2021,lastYear:2031};
 const phases=[p("2010-01-01",100),p("2050-01-01",500)];
 const before=JSON.stringify({evidence,phases});
 const years=dcaCalendarYears(phases,evidence,30,2026);
 assert.equal(years[0],2010);assert.equal(years.at(-1),2055);
 assert.equal(years.length,46);
 assert.equal(dcaCalendarYears([],evidence,3,2050).at(-1),2050);
 assert.deepEqual(dcaCalendarYears([],evidence,3,2026),Array.from({length:11},(_,i)=>2021+i));
 assert.equal(JSON.stringify({evidence,phases}),before);
});
test("DCA navigation is bounded at calendar edges and distinguishes missing history from future",()=>{
 const evidence={asOf:"2199-12-01",firstYear:2194,lastYear:2204};
 const years=dcaCalendarYears([p("1900-01-01",10)],evidence,30,2200);
 assert.equal(years.length,301);assert.equal(years[0],1900);assert.equal(years.at(-1),2200);
 assert.equal(dcaEvidenceYearStatus(evidence,2193),"outside");
 assert.equal(dcaEvidenceYearStatus(evidence,2194),"loaded");
 assert.equal(dcaEvidenceYearStatus(evidence,2199),"partial");
 assert.equal(dcaEvidenceYearStatus(evidence,2200),"future");
 assert.throws(()=>dcaCalendarYears([],evidence,31,2200),RangeError);
 assert.throws(()=>dcaEvidenceYearStatus(evidence,2201),RangeError);
});
