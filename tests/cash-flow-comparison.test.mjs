import test from "node:test";
import assert from "node:assert/strict";
import {buildCashFlowComparisonEvidence,parseCashFlowComparison} from "../lib/shared/cash-flow-comparison.ts";
const rows=["2026-06","2026-07","2026-08","2026-09","2026-10","2026-11"].map((month,i)=>({month,grossCzk:i<3?100:200,netCzk:i<3?20:70}));
test("adjacent completed windows use weighted rates and exclude current and future months",()=>{
 const data=buildCashFlowComparisonEvidence([...rows,{month:"2026-12",grossCzk:999,netCzk:999},{month:"2027-01",grossCzk:999,netCzk:999}],"2026-12",3);
 const r=parseCashFlowComparison(data,3);
 assert.deepEqual([r.previous.from,r.previous.to,r.recent.from,r.recent.to],["2026-06","2026-08","2026-09","2026-11"]);
 assert.equal(r.previous.savingsRatePct,20);
 assert.equal(r.recent.savingsRatePct,35);
 assert.deepEqual(r.delta,{grossCzk:300,netCzk:150,savingsRatePp:15});
 assert.equal(data.rows.length,6);
});
test("missing and zero-income months remain distinct",()=>{
 const r=parseCashFlowComparison(buildCashFlowComparisonEvidence(rows.filter(x=>x.month!=="2026-08"),"2026-12",3),3);
 assert.deepEqual(r.previous.missingMonths,["2026-08"]);
 assert.equal(r.previous.netCzk,null);
 assert.equal(r.delta.savingsRatePp,null);
 assert.equal(r.recent.savingsRatePct,35);
 const zero=parseCashFlowComparison(buildCashFlowComparisonEvidence(rows.map(x=>({...x,grossCzk:0})),"2026-12",3),3);
 assert.equal(zero.previous.grossCzk,0);
 assert.equal(zero.previous.savingsRatePct,null);
 assert.equal(zero.delta.netCzk,150);
});
test("malformed evidence, duplicate months, wrong scopes and private extras fail closed",()=>{
 const evidence=buildCashFlowComparisonEvidence(rows,"2026-12",3);
 for(const bad of [{...evidence,period:6},{...evidence,extra:"private"},{...evidence,rows:[rows[0],rows[0]]},{...evidence,rows:[{...rows[0],month:"2026-12"}]},{...evidence,rows:[{...rows[0],grossCzk:NaN}]},{...evidence,rows:[{...rows[0],account:"private"}]}])assert.throws(()=>parseCashFlowComparison(bad,3),RangeError);
 const empty=parseCashFlowComparison(buildCashFlowComparisonEvidence([],"2027-01",12),12);
 assert.equal(empty.previous.from,"2025-01");assert.equal(empty.recent.from,"2026-01");assert.equal(empty.recent.to,"2026-12");
 assert.equal(empty.recent.observedMonths,0);
});
