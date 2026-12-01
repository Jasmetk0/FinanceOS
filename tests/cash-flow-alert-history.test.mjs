import test from "node:test";
import assert from "node:assert/strict";
import {buildCashFlowComparisonEvidence,parseCashFlowComparison} from "../lib/shared/cash-flow-comparison.ts";
import {CASH_FLOW_HISTORY_KEY,CASH_FLOW_HISTORY_LIMIT,createCashFlowHistoryEntry,parseCashFlowHistory,readCashFlowHistory,appendCashFlowHistory,clearCashFlowHistory} from "../lib/shared/cash-flow-alert-history.ts";
const rows=["2026-06","2026-07","2026-08","2026-09","2026-10","2026-11"].map((month,i)=>({month,grossCzk:i<3?100:90,netCzk:i<3?20:-10}));
const report=parseCashFlowComparison(buildCashFlowComparisonEvidence(rows,"2026-12",3),3);
const limits={savingsDropPp:5,incomeDropPct:10};
const entry=createCashFlowHistoryEntry(report,limits,"2026-12-01T22:00:00.000Z");
function storage(initial=null){let raw=initial;return {getItem(k){assert.equal(k,CASH_FLOW_HISTORY_KEY);return raw;},setItem(k,v){assert.equal(k,CASH_FLOW_HISTORY_KEY);raw=v;}};}
test("history stores only fixed states, dates, period and thresholds",()=>{
 assert.deepEqual(entry.statuses,{coverage:"observed","negative-net":"attention","savings-drop":"attention","income-drop":"attention"});
 const s=storage(),raw=readCashFlowHistory(s);
 assert.deepEqual(parseCashFlowHistory(raw),[]);
 const next=appendCashFlowHistory(raw,entry,s);
 assert.deepEqual(parseCashFlowHistory(next),[entry]);
 assert.deepEqual(Object.keys(JSON.parse(next).entries[0]).sort(),["period","previousFrom","recentTo","savedAt","statuses","thresholds"]);
 assert.ok(!next.includes("grossCzk")&&!next.includes("netCzk")&&!next.includes("detail"));
 assert.throws(()=>appendCashFlowHistory(next,{...entry,savedAt:"2026-12-02T00:00:00.000Z"},s),/už je uložen/);
 assert.throws(()=>appendCashFlowHistory(raw,{...entry,thresholds:{savingsDropPp:12,incomeDropPct:20}},s),/změnila/);
 assert.equal(readCashFlowHistory(s),next);
});
test("different thresholds or observed statuses retain separate snapshots",()=>{
 const s=storage();
 const first=appendCashFlowHistory("",entry,s);
 const second=appendCashFlowHistory(first,createCashFlowHistoryEntry(report,{savingsDropPp:100,incomeDropPct:20},"2026-12-02T00:00:00.000Z"),s);
 assert.equal(parseCashFlowHistory(second).length,2);
 assert.equal(parseCashFlowHistory(second)[0].statuses["income-drop"],"observed");
 assert.deepEqual(parseCashFlowHistory(clearCashFlowHistory(second,s)),[]);
});
test("corrupt, oversized and future-period histories cannot be silently overwritten",()=>{
 const encode=entries=>JSON.stringify({version:1,entries});
 for(const bad of ["{","x".repeat(64001),encode([{...entry,detail:"private"}]),encode([{...entry,recentTo:"2026-12"}]),encode([{...entry,savedAt:"invalid"}]),encode([{...entry,statuses:{...entry.statuses,coverage:"unknown"}}]),encode(Array(CASH_FLOW_HISTORY_LIMIT+1).fill(entry))]){
   const s=storage(bad);
   assert.equal(parseCashFlowHistory(bad),null);
   assert.throws(()=>appendCashFlowHistory(bad,entry,s));
   assert.equal(readCashFlowHistory(s),bad);
   assert.deepEqual(parseCashFlowHistory(clearCashFlowHistory(bad,s)),[]);
 }
 const full=encode(Array.from({length:CASH_FLOW_HISTORY_LIMIT},(_,i)=>({...entry,thresholds:{savingsDropPp:i+1,incomeDropPct:10}})));
 const s=storage(full);
 assert.throws(()=>appendCashFlowHistory(full,entry,s),/plná/);
 assert.equal(readCashFlowHistory(s),full);
});
