import test from "node:test";
import assert from "node:assert/strict";
import {localPortfolioReturn} from "../lib/shared/portfolio-local-return.ts";
const v=(date,valueCzk)=>({date,valueCzk}),f=(date,amountCzk)=>({date,amountCzk});
const asOf="2026-02-01";
const valuations=[v("2024-12-01",50),v("2026-01-01",0),v("2026-01-02",100),v("2026-01-12",220),v("2026-01-22",242),v(asOf,999)];
const flows=[f("2026-01-02",100),f("2026-01-12",100),f(asOf,900)];
test("independent local period excludes opening flow, current day and early zero",()=>{
 const d=localPortfolioReturn({valuations,flows,gapDates:[]},asOf,"1R");
 assert.equal(d.start,"2026-01-02");assert.equal(d.end,"2026-01-22");assert.equal(d.valuationCount,3);
 assert.equal(d.report.flowCount,1);assert.equal(d.report.whole.netFlowsCzk,100);
 assert.ok(Math.abs(d.report.linkedPct-32)<1e-9);
});
test("local return blocks unresolved flows within its own window",()=>{
 const d=localPortfolioReturn({valuations,flows,gapDates:["2026-01-11"]},asOf,"1R");
 assert.equal(d.report,null);assert.match(d.reason,/nejasné/);
 assert.ok(localPortfolioReturn({valuations,flows,gapDates:["2026-01-02",asOf]},asOf,"1R").report);
});
test("sparse local history permits whole Dietz but withholds linked risk",()=>{
 const d=localPortfolioReturn({valuations:[v("2025-12-01",100),v("2026-01-15",110)],flows:[],gapDates:[]},asOf,"1R");
 assert.equal(d.report.whole.returnPct,10);assert.equal(d.report.linkedPct,null);
});
test("invalid or duplicate evidence and absent endpoints fail closed",()=>{
 for(const evidence of [
  {valuations:[...valuations,valuations[2]],flows,gapDates:[]},
  {valuations,flows,gapDates:["2026-02-30"]},
  {valuations,flows:[f("unknown",1)],gapDates:[]},
  {valuations:[v("2026-01-02",100)],flows:[],gapDates:[]},
  {valuations:[v("2026-01-02",NaN),v("2026-01-12",100)],flows:[],gapDates:[]}
 ])assert.equal(localPortfolioReturn(evidence,asOf,"1R").report,null);
});
