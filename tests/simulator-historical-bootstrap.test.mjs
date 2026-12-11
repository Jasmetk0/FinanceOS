import test from "node:test";
import assert from "node:assert/strict";
import {runHistoricalBootstrap,historicalBlockStarts,RETIREMENT_RISK_DEFAULTS} from "../lib/simulator/risk.ts";
import {calibrateHistoricalIndices} from "../lib/shared/historical-index-calibration.ts";
import {buildCalibrationTransfer,parseCalibrationTransfer} from "../lib/shared/calibration-transfer.ts";
const end=i=>new Date(Date.UTC(2020,i+1,0)).toISOString().slice(0,10);
const sample=Array.from({length:36},(_,i)=>({start:end(i),end:end(i+1),gross:[1.01,0.99]}));
const input={...RETIREMENT_RISK_DEFAULTS,years:2,retirementAfterYears:0,trials:100,initialCzk:10000,monthlyContributionCzk:0,retirementIncomeMonthlyRealCzk:0,annualInflationPct:0,seed:42};
test("shared months and fixed weights: constant weighted gross produces exact deterministic capital",()=>{
 const d=runHistoricalBootstrap(input,sample,[50,50],3);
 assert.ok(Math.abs(d.medianFinalRealCzk-10000)<1e-7);
 assert.equal(d.eligibleBlocks,34);assert.equal(d.sampleMonths,36);
 assert.equal(d.p10FinalRealCzk,d.p90FinalRealCzk);
});
test("blocks never cross missing months, including at sample ends",()=>{
 const g=sample.filter((_,i)=>i!==10);
 const starts=historicalBlockStarts(g,2,4);
 assert.ok(starts.every(i=>g.slice(i,i+4).every((p,j)=>j===0||p.start===g[i+j-1].end)));
 assert.ok(!starts.includes(9));assert.ok(!starts.includes(g.length-3));
 assert.throws(()=>historicalBlockStarts(g,2,13));
});
test("seeded resampling is reproducible and varying sample changes outcomes",()=>{
 const s=sample.map((p,i)=>({...p,gross:[i%2?.8:1.2,1]}));
 const a=runHistoricalBootstrap(input,s,[100,0],3);
 assert.deepEqual(a,runHistoricalBootstrap(input,s,[100,0],3));
 assert.ok(a.p10FinalRealCzk<a.p90FinalRealCzk);
 assert.notDeepEqual(a.points,runHistoricalBootstrap({...input,seed:43},s,[100,0],3).points);
 assert.throws(()=>runHistoricalBootstrap(input,s,[90,0],3));
 assert.throws(()=>runHistoricalBootstrap(input,s.slice(0,20),[100,0],3));
});
test("calibration export retains aligned observations and legacy packets remain readable",()=>{
 const rows=["a","b"].map((id,j)=>({id,name:id,currency:"CZK",basis:"price",source:"test",lastUpdated:null,warning:null,points:Array.from({length:37},(_,i)=>({date:end(i),close:Math.exp(.01*i+(j?-.03:.02)*(i%2))}))}));
 const r=calibrateHistoricalIndices(rows,"2020-01-01","2024-01-01");
 const t=buildCalibrationTransfer(r,rows);
 assert.equal(t.sample.length,36);assert.deepEqual(parseCalibrationTransfer(JSON.stringify(t)),t);
 const legacy={...t};delete legacy.sample;assert.equal(parseCalibrationTransfer(JSON.stringify(legacy)).sample,undefined);
 assert.throws(()=>parseCalibrationTransfer(JSON.stringify({...t,sample:t.sample.slice(1)})));
});
