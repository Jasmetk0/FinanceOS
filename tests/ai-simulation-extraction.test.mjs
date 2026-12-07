import test from "node:test";
import assert from "node:assert/strict";
import {extractSimulationParameters,simulationDraftFromExtraction} from "../lib/shared/ai-simulation-extraction.ts";
import {parseAiSimulationDraft,buildSimulationAnalysis} from "../lib/shared/ai-simulation-evidence.ts";
test("explicit Czech simulation assumptions with grouped money and annual rates",()=>{
 const result=extractSimulationParameters("Kolik budu mít za 20 let při investování 8 000 Kč měsíčně a ročním výnosu 10 %?");
 assert.deepEqual(result,{values:{monthlyContributionCzk:8000,years:20,annualReturnPct:10},ambiguous:[]});
 assert.deepEqual(extractSimulationParameters("pocatecni kapital 500\u202f000 Kc, vynos 7,5 % rocne, inflace 2.5 % rocne").values,{initialCzk:500000,annualReturnPct:7.5,annualInflationPct:2.5});
 assert.equal(extractSimulationParameters("roční výnos −5 %").values.annualReturnPct,-5);
});
test("all eight assumptions can be proposed, including explicit zero; no silent defaults",()=>{
 const q="Počáteční kapitál 100 000 Kč, měsíční vklad 1 000 Kč, za 10 let, roční výnos 0 %, roční inflace 0 %, roční růst vkladů 0 %, roční míra výběru 3 %, cílový měsíční příjem v dnešních cenách 500 Kč";
 const result=extractSimulationParameters(q);
 assert.deepEqual(result,{values:{initialCzk:100000,monthlyContributionCzk:1000,years:10,annualReturnPct:0,annualInflationPct:0,annualContributionIncreasePct:0,withdrawalRatePct:3,targetMonthlyIncomeCzk:500},ambiguous:[]});
 const input=parseAiSimulationDraft(simulationDraftFromExtraction(result));
 assert.ok(input);assert.match(buildSimulationAnalysis(input).findings[0].detail,/220\s000,00 Kč/);
 const partial=simulationDraftFromExtraction(extractSimulationParameters("za 20 let"));
 assert.equal(partial.years,"20");assert.equal(partial.initialCzk,"");assert.equal(parseAiSimulationDraft(partial),null);
});
test("unsupported units, ranges, ages and unqualified rates are not guessed",()=>{
 for(const q of ["výnos 10 %","inflace 3 %","ve 40 letech","měsíční vklad 500 USD","počáteční kapitál 0,5 mil. Kč","počáteční kapitál 100.000 Kč","za 10 až 20 let","roční výnos 8 až 10 %","bez inflace","cílový měsíční příjem 500 Kč","x".repeat(301),null,{}])
   assert.deepEqual(extractSimulationParameters(q).values,{},String(q));
});
test("conflicting, negated and out-of-range candidates are withheld",()=>{
 for(const [q,key] of [
 ["roční výnos 5 %, roční výnos 10 %","annualReturnPct"],
 ["roční výnos 5 % až 10 %","annualReturnPct"],
 ["ne roční výnos 5 %","annualReturnPct"],
 ["měsíční vklad -100 Kč","monthlyContributionCzk"],
 ["za 80 let","years"],
 ["roční míra výběru 0 %","withdrawalRatePct"],
 ]){
   const result=extractSimulationParameters(q);
   assert.equal(result.values[key],undefined,q);assert.ok(result.ambiguous.includes(key),q);
   assert.equal(simulationDraftFromExtraction(result)[key],"",q);
 }
 assert.equal(extractSimulationParameters("roční výnos 5 %, roční výnos 5 %").values.annualReturnPct,5);
});
