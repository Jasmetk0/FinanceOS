import test from "node:test";
import assert from "node:assert/strict";
import {buildCashFlowComparisonEvidence,parseCashFlowComparison} from "../lib/shared/cash-flow-comparison.ts";
import {evaluateCashFlowAlerts} from "../lib/shared/cash-flow-alerts.ts";
const months=["2026-06","2026-07","2026-08","2026-09","2026-10","2026-11"];
function evaluate(gross,net,missing=[]){
 const rows=months.map((month,i)=>({month,grossCzk:gross[i<3?0:1],netCzk:net[i<3?0:1]})).filter(r=>!missing.includes(r.month));
 const r=parseCashFlowComparison(buildCashFlowComparisonEvidence(rows,"2026-12",3),3);
 return Object.fromEntries(evaluateCashFlowAlerts(r).map(a=>[a.id,a.status]));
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
