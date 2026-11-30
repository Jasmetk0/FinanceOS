import test from "node:test";
import assert from "node:assert/strict";
import {summarizeDcaPlans,previewDcaIndexation,dcaCalendar} from "../lib/shared/dca-calendar.ts";
const p=(assetId,start,amountCzk,frequency="daily")=>({assetId,label:assetId,start,amountCzk,frequency});
test("summary adds exact planned instruments, excludes unrelated evidence and tracks missing months",()=>{
 const phases=[p("a","2027-01-01",260),p("b","2027-01-31",500,"monthly")];
 const evidence=[{assetId:"a",month:"2027-01",knownCzk:1000,buyCount:2,unpricedCount:1},{assetId:"c",month:"2027-01",knownCzk:999,buyCount:1,unpricedCount:0}];
 const d=summarizeDcaPlans(phases,2027,"2027-02-01",evidence);
 assert.equal(d.plannedCzk,100900);
 assert.equal(d.monthly[0].plannedCzk,8560);
 assert.equal(d.recordedCzk,1000);
 assert.equal(d.unpricedCount,1);
 assert.equal(d.dueMonthsWithoutPricedEvidence,2);
 assert.equal(d.assets.length,2);
});
test("empty or entirely missing evidence never becomes a recorded zero",()=>{
 const d=summarizeDcaPlans([p("a","2027-01-01",260)],2027,"2026-11-30",[]);
 assert.equal(d.recordedCzk,null);assert.equal(d.dueCzk,0);
 assert.equal(summarizeDcaPlans([],2027,"2026-11-30",[]).recordedCzk,null);
});
test("explicit future inflation preview creates 260 CZK phase without altering 250 CZK history",()=>{
 const phases=[p("a","2026-01-01",250)];
 const next=previewDcaIndexation(phases,"a","2027-01-01","2026-11-30",4,10);
 assert.deepEqual(next,p("a","2027-01-01",260));
 assert.equal(phases.length,1);
 assert.equal(dcaCalendar([...phases,next],"a",2026,"2026-11-30",[]).reduce((s,r)=>s+r.plannedCzk,0),91250);
 assert.equal(dcaCalendar([...phases,next],"a",2027,"2026-11-30",[]).reduce((s,r)=>s+r.plannedCzk,0),94900);
});
test("indexation rejects retrospective dates, conflicting phases, paused plans and invalid inputs",()=>{
 const phases=[p("a","2026-01-01",250),p("a","2028-01-01",300)];
 for(const args of [
 [phases,"a","2027-01-01","2026-11-30",4,1],
 [phases,"a","2028-01-01","2026-11-30",4,1],
 [[p("a","2026-01-01",0)],"a","2027-01-01","2026-11-30",4,1],
 [[p("a","2026-01-01",250)],"a","2026-11-30","2026-11-30",4,1],
 [[p("a","2026-01-01",250)],"a","2027-01-01","2026-11-30",NaN,1],
 [[p("a","2026-01-01",250)],"a","2027-01-01","2026-11-30",4,3],
 ])assert.equal(previewDcaIndexation(...args),null);
 assert.equal(previewDcaIndexation([p("a","2026-01-01",250)],"a","2027-01-01","2026-11-30",-2,1).amountCzk,245);
});
