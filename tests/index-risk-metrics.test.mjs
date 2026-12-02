import test from "node:test";
import assert from "node:assert/strict";
import {indexRiskMetrics} from "../lib/shared/index-risk-metrics.ts";
import {indexPeriodStart} from "../lib/shared/market-index-benchmarks.mjs";
const rows=values=>values.map((close,i)=>({date:"2026-01-"+String(i+1).padStart(2,"0"),close}));
test("maximum drawdown, distinct peak/trough and recovery, not simple period return",()=>{
 const data=rows([100,120,90,120,130,117]);
 const m=indexRiskMetrics(data,"2026-01-01","2026-01-06");
 assert.equal(m.maxDrawdownPct,-25);assert.equal(m.peakDate,"2026-01-02");assert.equal(m.troughDate,"2026-01-03");
 assert.equal(m.recoveredAt,"2026-01-04");assert.equal(m.daysToRecovery,2);
 assert.ok(Math.abs(m.currentDrawdownPct+10)<1e-8);
 assert.ok(Math.abs(m.returnPct-17)<1e-8);assert.equal(m.cagr,null);assert.equal(m.volatilityPct,null);
});
test("new deeper drawdown resets the prior recovery",()=>{
 const m=indexRiskMetrics(rows([100,80,100,120,60]),"2026-01-01","2026-01-05");
 assert.equal(m.maxDrawdownPct,-50);assert.equal(m.recoveredAt,null);assert.equal(m.peakDate,"2026-01-04");
});
test("monotonic values do not fabricate a recovery event",()=>{
 const m=indexRiskMetrics(rows([100,110,120]),"2026-01-01","2026-01-03");
 assert.equal(m.maxDrawdownPct,0);assert.equal(m.peakDate,null);assert.equal(m.recoveredAt,null);
});
test("exact endpoints and positive unique observations required",()=>{
 const data=rows([100,110,120]);
 assert.equal(indexRiskMetrics(data,"2025-12-31","2026-01-03"),null);
 assert.throws(()=>indexRiskMetrics([...data,data[1]],"2026-01-01","2026-01-03"));
 assert.throws(()=>indexRiskMetrics(rows([100,0,120]),"2026-01-01","2026-01-03"));
});
test("long gaps suppress annualized volatility; 20 valid daily moves permit it",()=>{
 const data=rows(Array.from({length:24},(_,i)=>100+i%2));
 assert.ok(indexRiskMetrics(data,"2026-01-01","2026-01-24").volatilityPct>0);
 const g=[...data,{date:"2026-02-05",close:105}];
 const m=indexRiskMetrics(g,"2026-01-01","2026-02-05");
 assert.equal(m.gaps,1);assert.equal(m.volatilityPct,null);
});
test("period start clamps month ends and leap dates without rollover",()=>{
 assert.equal(indexPeriodStart("1M","2026-03-31"),"2026-02-28");
 assert.equal(indexPeriodStart("1R","2028-02-29"),"2027-02-28");
 const m=indexRiskMetrics([{date:"2025-01-01",close:100},{date:"2026-01-01",close:110}],"2025-01-01","2026-01-01");
 assert.ok(Math.abs(m.cagr-10)<.01);
});
