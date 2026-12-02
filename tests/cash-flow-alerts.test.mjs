import test from "node:test";
import assert from "node:assert/strict";
import {buildCashFlowComparisonEvidence,parseCashFlowComparison} from "../lib/shared/cash-flow-comparison.ts";
import {evaluateCashFlowAlerts,parseCashFlowAlertThresholds,DEFAULT_CASH_FLOW_ALERT_THRESHOLDS} from "../lib/shared/cash-flow-alerts.ts";
const months=["2026-06","2026-07","2026-08","2026-09","2026-10","2026-11"];
function evaluate(gross,net,missing=[],thresholds){
 const rows=months.map((month,i)=>({month,grossCzk:gross[i<3?0:1],netCzk:net[i<3?0:1]})).filter(r=>!missing.includes(r.month));
 const r=parseCashFlowComparison(buildCashFlowComparisonEvidence(rows,"2026-12",3),3);
 return Object.fromEntries(evaluateCashFlowAlerts(r,thresholds).map(a=>[a.id,a.status]));
}
test("cash-flow warnings trigger at inclusive threshold and negative net",()=>{
 assert.deepEqual(evaluate([100,90],[20,-10]),{coverage:"observed","negative-net":"attention","savings-drop":"attention","income-drop":"attention"});
 assert.deepEqual(evaluate([100,100],[20,15]),{coverage:"observed","negative-net":"observed","savings-drop":"attention","income-drop":"observed"});
 assert.deepEqual(evaluate([100,91],[20,20]),{coverage:"observed","negative-net":"observed","savings-drop":"observed","income-drop":"observed"});
});
test("missing months and nonpositive income suppress unsupported changes",()=>{
 assert.deepEqual(evaluate([100,90],[20,-10],["2026-08"]),{coverage:"unavailable","negative-net":"attention","savings-drop":"unavailable","income-drop":"unavailable"});
 assert.deepEqual(evaluate([100,90],[20,-10],["2026-10"]),{coverage:"unavailable","negative-net":"unavailable","savings-drop":"unavailable","income-drop":"unavailable"});
 assert.deepEqual(evaluate([0,0],[0,0]),{coverage:"observed","negative-net":"observed","savings-drop":"unavailable","income-drop":"unavailable"});
});

test("custom positive thresholds change only the two configurable warnings",()=>{
 const before=JSON.stringify(DEFAULT_CASH_FLOW_ALERT_THRESHOLDS);
 const strict=evaluate([100,90],[20,12],[],{savingsDropPp:1,incomeDropPct:5});
 const relaxed=evaluate([100,90],[20,12],[],{savingsDropPp:10,incomeDropPct:20});
 assert.equal(strict["savings-drop"],"attention");
 assert.equal(strict["income-drop"],"attention");
 assert.equal(relaxed["savings-drop"],"observed");
 assert.equal(relaxed["income-drop"],"observed");
 assert.equal(strict.coverage,relaxed.coverage);
 assert.equal(strict["negative-net"],relaxed["negative-net"]);
 assert.equal(JSON.stringify(DEFAULT_CASH_FLOW_ALERT_THRESHOLDS),before);
 assert.equal(evaluate([100,90],[20,12],["2026-08"],{savingsDropPp:1,incomeDropPct:5})["income-drop"],"unavailable");
});
test("threshold validation rejects invalid numbers and unexpected fields",()=>{
 assert.deepEqual(parseCashFlowAlertThresholds({savingsDropPp:0.01,incomeDropPct:100}),{savingsDropPp:0.01,incomeDropPct:100});
 for(const n of [0,-1,100.01,NaN,Infinity,0.001,"5",null]){
   assert.equal(parseCashFlowAlertThresholds({savingsDropPp:n,incomeDropPct:10}),null);
   assert.equal(parseCashFlowAlertThresholds({savingsDropPp:5,incomeDropPct:n}),null);
 }
 assert.equal(parseCashFlowAlertThresholds({savingsDropPp:5,incomeDropPct:10,extra:true}),null);
 assert.throws(()=>evaluate([100,90],[20,12],[],{savingsDropPp:0,incomeDropPct:10}),RangeError);
});
