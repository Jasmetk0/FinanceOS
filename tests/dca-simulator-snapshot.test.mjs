import test from "node:test";
import assert from "node:assert/strict";
import {dcaSimulatorSnapshot,appendDcaSnapshot} from "../lib/simulator/dca-snapshot.ts";
import {SIMULATOR_DEFAULTS,simulate} from "../lib/simulator/engine.ts";
const p=(start,amountCzk,assetId="a",frequency="daily")=>({assetId,label:assetId,start,amountCzk,frequency});
test("next twelve complete months cross year and preserve exact future phase totals",()=>{
 const d=dcaSimulatorSnapshot([p("2026-01-01",250),p("2027-01-01",260)],"2026-11-30");
 assert.equal(d.months[0].month,"2026-12");
 assert.equal(d.months[0].amountCzk,7750);
 assert.equal(d.months[1].amountCzk,8060);
 assert.equal(d.months[2].amountCzk,7280);
 assert.equal(d.totalCzk,94590);
 assert.equal(d.months[11].month,"2027-11");
});
test("snapshot includes zero months and merges consecutive equal monthly contributions",()=>{
 const d=dcaSimulatorSnapshot([p("2027-03-01",500,"a","monthly"),p("2027-06-01",0,"a","monthly")],"2026-12-10");
 assert.deepEqual(d.rules.map(r=>[r.startMonth,r.endMonth,r.amountCzk]),[[1,2,0],[3,5,500],[6,12,0]]);
 assert.equal(d.totalCzk,1500);
});
test("exact DCA override avoids double counting and preserves existing extra flows",()=>{
 const d=dcaSimulatorSnapshot([p("2027-01-01",260)],"2026-12-31");
 const extra={id:"extra",label:"extra",kind:"deposit",startMonth:1,endMonth:1,amountCzk:100,annualIncreasePct:0};
 const rules=appendDcaSnapshot([extra],d);
 const inputs={...SIMULATOR_DEFAULTS,initialCzk:0,monthlyContributionCzk:5000,annualReturnPct:0,annualInflationPct:0,annualContributionIncreasePct:0};
 const f=simulate(inputs,13,[],rules);
 assert.equal(f.points[1].monthlyDepositCzk,8160);
 assert.equal(f.points[12].paidInCzk,95000);
 assert.equal(f.points[13].monthlyDepositCzk,5000);
 assert.equal(f.last.paidInCzk,100000);
});
test("existing base contribution overlap, duplicate imports and empty plan fail closed",()=>{
 const d=dcaSimulatorSnapshot([p("2027-01-01",260)],"2026-12-31");
 const rules=appendDcaSnapshot([],d);
 assert.throws(()=>appendDcaSnapshot(rules,d));
 assert.throws(()=>appendDcaSnapshot([],dcaSimulatorSnapshot([],"2026-12-31")));
 assert.throws(()=>dcaSimulatorSnapshot([],"2026-02-30"));
});
