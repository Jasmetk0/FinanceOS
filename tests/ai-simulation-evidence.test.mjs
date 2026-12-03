import test from "node:test";
import assert from "node:assert/strict";
import {buildSimulationAnalysis,parseAiSimulationInputs,parseAiSimulationDraft,emptyAiSimulationDraft} from "../lib/shared/ai-simulation-evidence.ts";
import {buildLocalQuestionHandoff,parseLocalAnalysis} from "../lib/shared/local-analysis.ts";
import {approvedModelHandoff,requestedSimulationAnalysis,createModelApprovalRegistry} from "../lib/server/model-approval.ts";
const input={initialCzk:100000,monthlyContributionCzk:1000,years:10,annualReturnPct:0,annualInflationPct:0,annualContributionIncreasePct:0,withdrawalRatePct:3,targetMonthlyIncomeCzk:500};
test("explicit scenario uses deterministic end-of-month contributions and separates hypothetical withdrawals",()=>{
 const r=buildSimulationAnalysis(input);
 assert.deepEqual(parseLocalAnalysis(r,r.schema),r);assert.throws(()=>parseLocalAnalysis(r));
 assert.match(r.findings[0].detail,/220\s000,00 Kč/);
 assert.match(r.findings[1].detail,/550,00 Kč/);
 assert.match(r.findings[1].detail,/měsíc 100/);
 const growth=buildSimulationAnalysis({...input,initialCzk:100000,monthlyContributionCzk:0,years:2,annualReturnPct:10,annualInflationPct:10});
 assert.match(growth.findings[0].detail,/121\s000,00 Kč/);
 assert.match(growth.findings[0].detail,/100\s000,00 Kč/);
 assert.match(buildSimulationAnalysis({...input,targetMonthlyIncomeCzk:0}).findings[1].detail,/Cíl příjmu nebyl stanoven/);
});
test("no defaults, unsafe ranges, extra keys or oversized output accepted",()=>{
 assert.equal(parseAiSimulationDraft(emptyAiSimulationDraft()),null);
 const draft=Object.fromEntries(Object.entries(input).map(([k,v])=>[k,String(v)]));
 assert.deepEqual(parseAiSimulationDraft(draft),parseAiSimulationInputs(input));
 for(const patch of [{years:0},{years:1.5},{annualReturnPct:Infinity},{initialCzk:"100000"},{withdrawalRatePct:0},{extra:"secret"},{monthlyContributionCzk:-1}]){
   assert.equal(parseAiSimulationInputs({...input,...patch}),null);
   assert.equal(buildSimulationAnalysis({...input,...patch}),null);
 }
 assert.equal(buildSimulationAnalysis({...input,initialCzk:1e12,years:60,annualReturnPct:50}),null);
 assert.equal(parseAiSimulationDraft({...draft,initialCzk:""}),null);
});
test("server reconstructs explicit scenario and consent binds exact assumptions and result",()=>{
 const report=buildSimulationAnalysis(input),model="local:1",date="2026-12-03T10:00:00Z";
 const handoff=buildLocalQuestionHandoff(report,"simulation",date,"Kolik budu mít?",undefined,input);
 assert.deepEqual(handoff.simulation,parseAiSimulationInputs(input));
 assert.match(handoff.instruction,/hypotetický scénář/);
 const body={model,confirmed:true,handoff:JSON.stringify(handoff,null,2)};
 assert.deepEqual(requestedSimulationAnalysis(body),{requested:true,report});
 assert.deepEqual(approvedModelHandoff(body,model,report),handoff);
 const changed={...input,initialCzk:200000};
 assert.equal(buildLocalQuestionHandoff(report,"simulation",date,"Otázka",undefined,changed),null);
 assert.equal(buildLocalQuestionHandoff(report,"simulation",date,"Otázka"),null);
 const bad={...body,handoff:JSON.stringify({...handoff,simulation:changed},null,2)};
 assert.equal(approvedModelHandoff(bad,model,requestedSimulationAnalysis(bad).report),null);
 const invalid={...body,handoff:JSON.stringify({...handoff,simulation:{...input,years:0}},null,2)};
 assert.deepEqual(requestedSimulationAnalysis(invalid),{requested:true,report:null});
 const registry=createModelApprovalRegistry(()=>1000),grant=registry.issue(model,body.handoff);
 assert.equal(registry.consume(grant.token,model,bad.handoff),false);
 assert.equal(registry.consume(grant.token,model,body.handoff),false);
});
