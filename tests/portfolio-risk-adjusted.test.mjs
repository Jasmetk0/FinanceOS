import test from "node:test";
import assert from "node:assert/strict";
import {calculateDietzReport} from "../lib/shared/portfolio-dietz.ts";
import {portfolioRiskAdjusted} from "../lib/shared/portfolio-risk-adjusted.ts";
const DAY=86400000;
const date=i=>new Date(Date.UTC(2025,0,3)+i*7*DAY).toISOString().slice(0,10);
function report(returns){
 let level=100;
 const points=[{date:date(0),valueCzk:level}];
 returns.forEach((r,i)=>{level*=1+r;points.push({date:date(i+1),valueCzk:level});});
 return calculateDietzReport(points,[]);
}
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,JSON.stringify({a,b}));
test("weekly Sharpe and Sortino use consistent intervals and annualized hurdle",()=>{
 const returns=Array.from({length:26},(_,i)=>i%2===0?.02:-.01);
 const d=portfolioRiskAdjusted(report(returns),0);
 const mean=.005,dev=Math.sqrt(26*.015**2/25),down=Math.sqrt(.01**2/2),annualizer=Math.sqrt(365.2425/7);
 near(d.sharpe,mean/dev*annualizer);near(d.sortino,mean/down*annualizer);near(d.volatilityPct,dev*annualizer*100);
 assert.equal(d.weeklyCount,26);assert.equal(d.cagrPct,null);
 assert.ok(portfolioRiskAdjusted(report(returns),5).sharpe<d.sharpe);
});
test("constant positive returns never yield fabricated infinite ratios",()=>{
 const d=portfolioRiskAdjusted(report(Array(26).fill(.01)),0);
 assert.equal(d.sharpe,null);assert.equal(d.sortino,null);near(d.volatilityPct,0);assert.equal(d.calmar,null);
});
test("missing Friday truncates latest block and does not mix unequal intervals",()=>{
 const r=report(Array.from({length:40},(_,i)=>i%2?.02:-.01));
 r.linkedPoints=r.linkedPoints.filter(p=>p.date!==date(20));
 const d=portfolioRiskAdjusted(r,0);
 assert.equal(d.weeklyCount,19);assert.equal(d.weeklyStart,date(21));assert.equal(d.sharpe,null);assert.equal(d.volatilityPct,null);
});
test("Calmar uses whole-period annualized growth and drawdown, not weekly block",()=>{
 const d=portfolioRiskAdjusted(report(Array.from({length:53},(_,i)=>i%2?.02:-.01)),0);
 assert.ok(d.cagrPct>0);near(d.calmar,d.cagrPct/1);
});
test("invalid chain and rate fail safely",()=>{
 const r=calculateDietzReport([{date:"2025-01-03",valueCzk:100},{date:"2025-03-07",valueCzk:120}],[]);
 assert.equal(portfolioRiskAdjusted(r,0),null);
 assert.throws(()=>portfolioRiskAdjusted(r,NaN));
 assert.throws(()=>portfolioRiskAdjusted(r,-100));
});
