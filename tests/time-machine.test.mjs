import test from "node:test";
import assert from "node:assert/strict";
import {selectTimeMachineEvidence,latestEvidenceDate,validCalendarDate,compareTimeMachineEvidence} from "../lib/shared/time-machine.ts";
const points=[
 {date:"2026-01-01",total:{valueCzk:0,profitCzk:0,returnPct:0},coverage:{complete:true,performanceComplete:true,knownProviders:["a"],missingProviders:[]}},
 {date:"2026-01-03",total:{valueCzk:100,estimatedValueCzk:120,profitCzk:40,returnPct:20},coverage:{complete:false,performanceComplete:true,knownProviders:["a"],missingProviders:["b"]}},
 {date:"2026-01-05",total:{valueCzk:500,profitCzk:200,returnPct:30},coverage:{complete:true,performanceComplete:false,knownProviders:["a","b"],missingProviders:[]}}
];
const flows=[{date:"2026-01-04",totalCzk:300,performanceComplete:true},{date:"2026-01-01",totalCzk:0,performanceComplete:true}];
const reconstructed=[{date:"2026-01-03",valueCzk:70,pricedAssets:1},{date:"2026-01-05",valueCzk:0,pricedAssets:0}];
const select=date=>selectTimeMachineEvidence(date,"2026-01-06",points,flows,reconstructed);
test("calendar dates reject normalization and future requests",()=>{
 assert.equal(validCalendarDate("2024-02-29"),true);
 for(const d of ["2026-02-29","2026-04-31","2026-1-01","bad"])assert.equal(validCalendarDate(d),false);
 assert.equal(select("2026-01-07"),null);
 assert.equal(select("2026-02-30"),null);
});
test("zero is evidence, not missing; no valuation or flow is borrowed from the future",()=>{
 assert.equal(select("2026-01-01").valueCzk,0);
 assert.equal(select("2026-01-01").contributionsCzk,0);
 const missing=select("2026-01-02");
 assert.equal(missing.valueCzk,null);
 assert.equal(missing.reconstructionCzk,null);
 assert.equal(missing.contributionsCzk,0);
 assert.equal(missing.contributionsThrough,"2026-01-01");
 assert.equal(select("1900-01-01").contributionsCzk,null);
});
test("partial and performance gaps cannot manufacture a total or profit",()=>{
 const partial=select("2026-01-03");
 assert.equal(partial.valueCzk,null);assert.equal(partial.estimateCzk,120);assert.equal(partial.profitCzk,null);
 assert.equal(partial.reconstructionCzk,70);assert.deepEqual(partial.missingProviders,["b"]);
 const gap=select("2026-01-05");
 assert.equal(gap.valueCzk,500);assert.equal(gap.profitCzk,null);assert.equal(gap.returnPct,null);
 assert.equal(gap.reconstructionCzk,null);assert.equal(gap.contributionsCzk,300);
});
test("latest evidence chooses available dates without assuming order or future evidence",()=>{
 assert.equal(latestEvidenceDate("2026-01-06",[points,flows,reconstructed,[{date:"2027-01-01"}]]),"2026-01-05");
 assert.equal(latestEvidenceDate("2026-01-06",[[]]),"2026-01-06");
});

test("comparison separates value change, known flows, cumulative P/L and percentage points",()=>{
 const a={...select("2026-01-01"),valueCzk:100,profitCzk:10,returnPct:10,contributionsCzk:90};
 const b={...a,date:"2026-01-02",valueCzk:180,profitCzk:30,returnPct:20,contributionsCzk:150};
 const c=compareTimeMachineEvidence(a,b);
 assert.equal(c.valueChangeCzk,80);assert.equal(c.valueChangePct,80);
 assert.equal(c.contributionsChangeCzk,60);assert.equal(c.profitChangeCzk,20);assert.equal(c.returnChangePoints,10);
 assert.equal(compareTimeMachineEvidence(a,a).valueChangeCzk,0);
 assert.equal(compareTimeMachineEvidence(b,a),null);
 assert.equal(compareTimeMachineEvidence({...a,valueCzk:0},b).valueChangePct,null);
});
test("comparison refuses changed provider coverage and unknown values; ledger remains independent",()=>{
 const a=select("2026-01-01"),b=select("2026-01-05");
 const c=compareTimeMachineEvidence(a,b);
 assert.equal(c.sameProviderCoverage,false);assert.equal(c.valueChangeCzk,null);
 assert.equal(c.profitChangeCzk,null);assert.equal(c.contributionsChangeCzk,300);
 assert.equal(compareTimeMachineEvidence(select("1900-01-01"),b).contributionsChangeCzk,null);
 assert.equal(compareTimeMachineEvidence(a,select("2026-01-03")).valueChangeCzk,null);
 assert.equal(compareTimeMachineEvidence({...a,performanceComplete:false},{...a,date:"2026-01-02"}).profitChangeCzk,null);
 assert.equal(compareTimeMachineEvidence(null,b),null);
});
