import test from "node:test";
import assert from "node:assert/strict";
import {normalizeLocationLimits,evaluateLocationLimits} from "../lib/xray/location-limits.ts";
import {validateInvestmentPlanSnapshot} from "../lib/shared/investment-plan-snapshot.ts";
import {buildInvestmentRules} from "../lib/shared/investment-rules-center.ts";
const r={totalCzk:1000,knownCzk:700,unknownCzk:300,locations:[{location:"United States",valueCzk:600},{location:"Japan",valueCzk:100}]};
const limit=(location,maxWeightPct)=>({location,label:location,maxWeightPct});
test("known and possible percentages distinguish breach, uncertainty and within snapshot",()=>{
 const d=evaluateLocationLimits(r,[limit("United States",50),limit("United States",70),limit("Japan",40),limit("Canada",20)]);
 assert.equal(d.unknownPct,30);assert.deepEqual(d.checks.map(x=>x.status),["over-recorded","uncertain","within-snapshot","uncertain"]);
 assert.deepEqual(d.checks.map(x=>x.possiblePct),[90,90,40,30]);
});
test("unknown or unbalanced portfolios never manufacture a satisfied limit",()=>{
 const empty=evaluateLocationLimits({totalCzk:0,knownCzk:0,unknownCzk:0,locations:[]},[limit("Japan",20)]);
 assert.equal(empty.checks[0].status,"unavailable");
 assert.throws(()=>evaluateLocationLimits({...r,unknownCzk:301},[]));
 assert.throws(()=>evaluateLocationLimits({...r,locations:[...r.locations,r.locations[0]]},[]));
});
test("optional backup field canonicalizes, validates duplicates and preserves older snapshots",()=>{
 const base={version:1,dca:[],weights:[],budgets:[]};
 assert.deepEqual(validateInvestmentPlanSnapshot({...base,locations:[]}),base);
 const snapshot={...base,locations:[limit("Japan",20)]};
 assert.deepEqual(validateInvestmentPlanSnapshot(snapshot),snapshot);
 assert.throws(()=>validateInvestmentPlanSnapshot({...base,locations:[limit("Japan",20),limit("Japan",30)]}));
 assert.throws(()=>validateInvestmentPlanSnapshot({...base,locations:[limit("Japan",101)]}));
 assert.equal(normalizeLocationLimits([limit("-",10)]).length,0);
});
test("central rules require X-Ray evidence rather than claiming a known weight",()=>{
 const d=buildInvestmentRules({version:1,dca:[],weights:[],budgets:[],locations:[limit("Japan",20)]},[],{positions:[],unassignedBuyCount:0},"2026-11-30");
 assert.equal(d.counts.locations,1);assert.equal(d.rows[0].status,"open-xray");assert.equal(d.rows[0].href,"/xray#location-limits");
});
