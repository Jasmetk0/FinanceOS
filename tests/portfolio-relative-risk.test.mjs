import test from "node:test";
import assert from "node:assert/strict";
import {calculateDietzReport} from "../lib/shared/portfolio-dietz.ts";
import {relativeBenchmarkMetrics} from "../lib/shared/portfolio-relative-risk.ts";
const DAY=86400000,W=365.2425/7;
const date=i=>new Date(Date.UTC(2025,0,3)+i*7*DAY).toISOString().slice(0,10);
function fixture(bReturns,pReturns){
 let p=100,b=100;
 const valuations=[{date:date(0),valueCzk:p}],quotes=[{date:date(0),levelCzk:b}];
 bReturns.forEach((r,i)=>{b*=1+r;p*=1+pReturns[i];quotes.push({date:date(i+1),levelCzk:b});valuations.push({date:date(i+1),valueCzk:p});});
 return {report:calculateDietzReport(valuations,[]),quotes};
}
const near=(a,b)=>{assert.notEqual(a,null);assert.ok(Math.abs(a-b)<1e-8,JSON.stringify({a,b}));};
const moves=Array.from({length:26},(_,i)=>i%2===0?.02:-.01);
test("exact linear weekly returns produce known beta, alpha, correlation and tracking error",()=>{
 const f=fixture(moves,moves.map(v=>.001+2*v));
 const r=relativeBenchmarkMetrics(f.report,f.quotes,0);
 near(r.beta,2);near(r.alphaPct,.001*W*100);near(r.correlation,1);near(r.rSquared,1);
 const dev=Math.sqrt(26*.015**2/25);
 near(r.trackingErrorPct,dev*Math.sqrt(W)*100);
 near(r.informationRatio,.006/dev*Math.sqrt(W));
 near(r.activeReturnPct,.006*W*100);
 assert.equal(r.weeklyCount,26);
});
test("identical returns yield zero tracking error and unavailable information ratio",()=>{
 const f=fixture(moves,moves);
 const r=relativeBenchmarkMetrics(f.report,f.quotes,3);
 near(r.beta,1);near(r.alphaPct,0);near(r.trackingErrorPct,0);assert.equal(r.informationRatio,null);
});
test("a missing shared Friday breaks the contiguous sample without forward-fill",()=>{
 const f=fixture(moves,moves);
 const r=relativeBenchmarkMetrics(f.report,f.quotes.filter(q=>q.date!==date(10)),0);
 assert.equal(r.weeklyCount,15);assert.equal(r.start,date(11));assert.equal(r.beta,null);assert.ok(r.reason);
});
test("flat index makes beta and alpha unavailable but tracking error remains computable",()=>{
 const f=fixture(moves.map(()=>0),moves);
 const r=relativeBenchmarkMetrics(f.report,f.quotes,0);
 assert.equal(r.beta,null);assert.equal(r.alphaPct,null);assert.equal(r.correlation,null);assert.ok(r.trackingErrorPct>0);
});
test("invalid inputs rejected and invalid portfolio chain withheld",()=>{
 const f=fixture(moves,moves);
 assert.throws(()=>relativeBenchmarkMetrics(f.report,[...f.quotes,f.quotes[0]],0));
 assert.throws(()=>relativeBenchmarkMetrics(f.report,f.quotes,NaN));
 assert.equal(relativeBenchmarkMetrics({...f.report,linkedPct:null},f.quotes,0),null);
});
test("same-day external deposits are excluded by the linked portfolio return",()=>{
 const f=fixture(moves,moves);
 let p=100;
 const valuations=[{date:date(0),valueCzk:p}],flows=[];
 moves.forEach((r,i)=>{p=p*(1+r)+100;valuations.push({date:date(i+1),valueCzk:p});flows.push({date:date(i+1),amountCzk:100});});
 const r=relativeBenchmarkMetrics(calculateDietzReport(valuations,flows),f.quotes,0);
 near(r.beta,1);near(r.alphaPct,0);near(r.trackingErrorPct,0);
});
