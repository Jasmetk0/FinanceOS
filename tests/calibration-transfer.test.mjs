import test from "node:test";
import assert from "node:assert/strict";
import {calibrateHistoricalIndices} from "../lib/shared/historical-index-calibration.ts";
import {buildCalibrationTransfer,parseCalibrationTransfer,validateCalibrationTransfer} from "../lib/shared/calibration-transfer.ts";
import {runCorrelatedRetirement,RETIREMENT_RISK_DEFAULTS} from "../lib/simulator/risk.ts";
const series=(id,k,currency="CZK")=>({id,name:"Index "+id,basis:"price",currency,source:"Yahoo + ČNB",lastUpdated:"2025-01-01",warning:null,points:Array.from({length:31},(_,i)=>({date:new Date(Date.UTC(2022,i+1,0)).toISOString().slice(0,10),close:Math.exp(.01*i+k*(i%2))}))});
const a=series("a",.02),b=series("b",-.03),rows=[a,b];
const report=(r=rows)=>calibrateHistoricalIndices(r,"2022-01-01","2024-08-15");
test("CZK transfer keeps exact parameters, identity order, sources, dates and explicit equal weights",()=>{
 const d=report(),r=buildCalibrationTransfer(d,rows);
 assert.equal(r.currency,"CZK");assert.equal(r.count,30);assert.equal(r.config.assets[0].weightPct,50);
 assert.equal(r.config.assets[1].id,"b");assert.equal(r.sources[1].name,b.name);
 assert.equal(r.config.assets[0].expectedAnnualReturnPct,d.metrics[0].annualExpectedPct);
 assert.deepEqual(r.config.correlation,d.correlations);
 assert.deepEqual(parseCalibrationTransfer(JSON.stringify(r)),r);
 const result=runCorrelatedRetirement({...RETIREMENT_RISK_DEFAULTS,years:2,retirementAfterYears:1,trials:100},r.config);
 assert.equal(result.points.length,3);
});
test("reject native currency, incomplete or constant sample, mismatched source",()=>{
 assert.throws(()=>buildCalibrationTransfer(report([series("a",.02,"USD")]),[a]));
 assert.throws(()=>buildCalibrationTransfer(report([series("a",0)]),[a]));
 assert.throws(()=>buildCalibrationTransfer(report(),[b,a]));
 assert.throws(()=>buildCalibrationTransfer(report([{...a,points:a.points.slice(0,12)}]),[a]));
});
test("reject tampered config, future month, duplicate identities and invalid sample size",()=>{
 const r=buildCalibrationTransfer(report(),rows);
 assert.throws(()=>validateCalibrationTransfer({...r,count:23}));
 assert.throws(()=>validateCalibrationTransfer({...r,asOf:r.end}));
 assert.throws(()=>validateCalibrationTransfer({...r,config:{...r.config,correlation:[[1,2],[2,1]]}}));
 assert.throws(()=>validateCalibrationTransfer({...r,sources:[r.sources[0],r.sources[0]]}));
 assert.throws(()=>parseCalibrationTransfer("x".repeat(64001)));
});
