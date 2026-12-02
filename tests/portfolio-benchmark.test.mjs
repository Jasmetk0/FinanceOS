import test from "node:test";
import assert from "node:assert/strict";
import {replayBenchmark} from "../lib/shared/portfolio-benchmark.ts";
const start={date:"2026-01-02",valueCzk:1000},end={date:"2026-01-06",valueCzk:1500};
const quotes=[{date:start.date,levelCzk:100},{date:"2026-01-05",levelCzk:200},{date:end.date,levelCzk:100}];
test("same capital and daily flows, weekend flow executes at next close",()=>{
 const d=replayBenchmark(start,end,quotes,[{date:"2026-01-02",amountCzk:10000},{date:"2026-01-03",amountCzk:200},{date:"2026-01-06",amountCzk:-100}]);
 assert.equal(d.benchmarkCzk,1000);assert.equal(d.differenceCzk,500);assert.equal(d.netFlowsCzk,100);assert.equal(d.daysMoved,1);
});
test("no flows equals change in CZK index level, not local-currency return",()=>{
 const d=replayBenchmark(start,end,[quotes[0],{date:end.date,levelCzk:120}],[]);
 assert.equal(d.benchmarkCzk,1200);assert.equal(d.differenceCzk,300);
});
test("withdrawal cannot create negative units or silently borrow",()=>{
 assert.throws(()=>replayBenchmark(start,end,quotes,[{date:"2026-01-05",amountCzk:-3000}]));
});
test("strict endpoints, valid unique levels and bounded gaps",()=>{
 assert.throws(()=>replayBenchmark(start,end,quotes.slice(1),[]));
 assert.throws(()=>replayBenchmark(start,end,[...quotes,quotes[1]],[]));
 assert.throws(()=>replayBenchmark(start,end,[quotes[0],{date:end.date,levelCzk:0}],[]));
 assert.throws(()=>replayBenchmark(start,{...end,date:"2026-01-20"},[quotes[0],{date:"2026-01-20",levelCzk:100}],[]));
});
test("invalid dated cash flow is rejected even when date cannot be assigned",()=>{
 assert.throws(()=>replayBenchmark(start,end,quotes,[{date:"invalid",amountCzk:100}]));
});
