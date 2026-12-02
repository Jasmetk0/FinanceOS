import test from "node:test";
import assert from "node:assert/strict";
import {compareRecordedDca} from "../lib/shared/dca-observed-comparison.ts";
const phases=[{assetId:"a",label:"A",start:"2026-06-01",frequency:"monthly",amountCzk:100},{assetId:"b",label:"B",start:"2026-09-01",frequency:"monthly",amountCzk:100}];
const row=(assetId,month,knownCzk,buyCount=1,unpricedCount=0)=>({assetId,month,knownCzk,buyCount,unpricedCount});
const evidence={asOf:"2026-12-02",firstYear:2021,lastYear:2031,assets:[],unassignedOrUndatedCount:1,months:[
 row("a","2026-06",300),row("a","2026-07",0,1,1),row("a","2026-09",200),row("a","2026-10",50,2,1),row("b","2026-09",100),row("other","2026-09",9999),row("a","2026-12",9999)]};
test("monthly caps prohibit cross-instrument and cross-month substitution",()=>{
 const before=JSON.stringify([phases,evidence]),r=compareRecordedDca(phases,evidence,3);
 assert.equal(r.previous.dueCzk,300);assert.equal(r.previous.knownCzk,300);assert.equal(r.previous.matchedCzk,100);
 assert.equal(r.previous.missingAssetMonths,2);
 assert.equal(r.recent.dueCzk,600);assert.equal(r.recent.knownCzk,350);assert.equal(r.recent.matchedCzk,250);
 assert.equal(r.recent.evidencedPlanPct,250/600*100);
 assert.equal(r.recent.partiallyPricedAssetMonths,1);assert.equal(r.recent.missingAssetMonths,3);
 assert.ok(r.rows.every(x=>x.month<"2026-12"&&x.assetId!=="other"));
 assert.equal(JSON.stringify([phases,evidence]),before);
});
test("no purchase evidence does not produce a fabricated zero-percent result",()=>{
 const r=compareRecordedDca(phases,{...evidence,months:[]},3);
 assert.equal(r.recent.evidencedPlanPct,null);assert.equal(r.recent.knownCzk,null);
 assert.equal(r.recent.missingAssetMonths,6);
 assert.equal(compareRecordedDca([],evidence,12).recent.dueCzk,0);
 assert.equal(compareRecordedDca(phases,{...evidence,firstYear:2027},3).recent.outsideHistoryAssetMonths,6);
});
test("phase changes and calendar boundaries retain the existing DCA occurrence rules",()=>{
 const p=[{assetId:"a",label:"A",start:"2024-01-31",frequency:"monthly",amountCzk:100},{assetId:"a",label:"A",start:"2026-02-15",frequency:"daily",amountCzk:10},{assetId:"a",label:"A",start:"2026-03-01",frequency:"daily",amountCzk:0}];
 const r=compareRecordedDca(p,{...evidence,months:[]},12);
 assert.equal(r.rows.length,15);
 assert.equal(r.rows.find(x=>x.month==="2026-02").dueCzk,140);
 assert.equal(r.rows.some(x=>x.month==="2026-03"),false);
 assert.throws(()=>compareRecordedDca(phases,{...evidence,months:[...evidence.months,evidence.months[0]]},3),RangeError);
});
