import test from "node:test";
import assert from "node:assert/strict";
import {inspectFinancialMetricGrounding as inspect,financialMetricCatalog,buildFinancialKnowledge} from "../lib/server/ai-metric-grounding.ts";
import {inspectFinancialNumberGrounding as numbers} from "../lib/server/ai-numeric-grounding.ts";
import {buildBudgetAnalysis} from "../lib/shared/ai-budget-evidence.ts";
import {buildPortfolioAnalysis} from "../lib/shared/ai-portfolio-evidence.ts";
import {buildPositionAnalysis} from "../lib/shared/ai-position-evidence.ts";
import {buildGoalAnalysis} from "../lib/shared/ai-goal-evidence.ts";
import {analyzeLocalEvidence} from "../lib/shared/local-analysis.ts";

const budget=buildBudgetAnalysis([{month:"2026-10",incomeCzk:10000,giftsCzk:1000,interestCzk:50,cashbackCzk:100,expensesCzk:7000,netCzk:4150}],"2026-10").findings;
const portfolioInput={accountCount:1,accountsWithoutCapitalEvidence:0,staleValuationCount:0,unclassifiedFlowCount:0,currentValueCzk:25000,depositsCzk:22000,withdrawalsCzk:2000,netContributedCzk:20000,externalRewardsCzk:1000,performanceExternalCapitalCzk:21000,estimatedProfitCzk:4000,simpleReturnPct:4000/21000*100,performanceStatus:"complete"};
const portfolio=buildPortfolioAnalysis(portfolioInput).findings;
const position=buildPositionAnalysis("TEST",{assetCount:1,holdingCount:1,quantityCount:1,quantity:3,valueCount:1,valueCzk:3000,pnlCount:1,pnlCzk:-400}).findings;

test("budget labels bind different amounts inside the same finding",()=>{
 const good=inspect("Příjmy celkem činí 11 150 Kč, příjmy: 10 000 Kč, dary: 1000 Kč. Výdaje jsou 7000 Kč. Čisté cash flow je 4150 Kč.",budget);
 assert.equal(good.checkedCount,5);assert.equal(good.passed,true);
 const wrong="Čisté výdaje jsou 4150 Kč.";
 assert.equal(numbers(wrong,budget).passed,true);
 const result=inspect(wrong,budget);assert.equal(result.passed,false);
 assert.deepEqual(result.rejected,[{metric:"budget-expenses",reason:"different-value"}]);
});
test("portfolio gross and net capital and profit remain distinct",()=>{
 for(const s of ["Hodnota portfolia je 25000 Kč.","Vklady činí 22000 Kč, čisté vklady jsou 20000 Kč.","Kapitál pro výpočet výkonnosti: 21000 Kč. Investiční zisk je 4000 Kč. Jednoduchá výnosnost je 19,05 %."]){
   const r=inspect(s,portfolio);assert.ok(r.checkedCount>0,s);assert.equal(r.passed,true,s);
 }
 for(const s of ["Čisté vklady jsou 22000 Kč.","Investiční zisk je 25000 Kč.","Jednoduchá výnosnost je 4000 Kč."]){
   assert.equal(numbers(s,portfolio).passed,true,s);assert.equal(inspect(s,portfolio).passed,false,s);
 }
});
test("withheld and missing metrics cannot borrow another available value",()=>{
 const partial=buildPortfolioAnalysis({...portfolioInput,unclassifiedFlowCount:1}).findings;
 assert.equal(numbers("Investiční zisk je 25000 Kč.",partial).passed,true);
 assert.deepEqual(inspect("Investiční zisk je 25000 Kč.",partial).rejected,[{metric:"portfolio-profit",reason:"missing-source"}]);
 const missing=buildPositionAnalysis("TEST",{assetCount:1,holdingCount:1,quantityCount:0,quantity:null,valueCount:0,valueCzk:null,pnlCount:1,pnlCzk:400}).findings;
 assert.equal(numbers("Hodnota pozice je 400 Kč.",missing).passed,true);
 assert.deepEqual(inspect("Hodnota pozice je 400 Kč.",missing).rejected,[{metric:"position-value",reason:"missing-source"}]);
 assert.equal(inspect("Hodnota pozice je 3000 Kč. Nerealizovaný výsledek je −400 Kč.",position).passed,true);
 assert.equal(inspect("Nerealizovaný výsledek je 3000 Kč.",position).passed,false);
});
test("goal metric labels and lexical coverage limits",()=>{
 const goal=buildGoalAnalysis("2026-12-01",{birthDate:null,targetAge:50,targetMonthlyIncomeCzk:10000,withdrawalRatePct:4}).findings;
 const ok=inspect("Měsíční cíl je 10000 Kč. Roční míra výběru je 4 %. Potřebný kapitál je 3 000 000 Kč.",goal);
 assert.equal(ok.checkedCount,3);assert.equal(ok.passed,true);
 assert.equal(inspect("Potřebný kapitál je 10000 Kč.",goal).passed,false);
 const unknown=inspect("To určitě stačí.",goal);
 assert.equal(unknown.checkedCount,0);assert.equal(unknown.semanticVerified,false);
});

const overviewInput={holdingValuesCzk:[400,300,155,145],accountCount:1,staleAccountCount:0,
 unreconciledAccountCount:0,unclassifiedFlowCount:0,performanceAccountCount:1,performanceStaleCount:0,recentMonths:[]};
const overview=analyzeLocalEvidence(overviewInput).findings;
const concentration=overview.find(f=>f.id==="concentration");

test("actual overview concentration binds the largest position and top three separately",()=>{
 assert.ok(concentration.detail.startsWith("Největší kladná pozice: 40 %. Tři největší: 85,5 %."));
 for(const [summary,count] of [
   ["Největší kladná pozice: 40 %.",1],
   ["Největší pozice tvoří 40 %.",1],
   ["Tři největší: 85,5 %.",1],
   ["Tři největší pozice tvoří 85.50 procent.",1],
   ["Největší pozice je +40,0 %. Tři největší kladné pozice jsou 85,5 %.",2],
   ["Tři největší pozice: 85,5 %, největší kladná pozice: 40 %.",2],
 ]){
   assert.equal(numbers(summary,overview).passed,true,summary);
   const result=inspect(summary,overview);
   assert.equal(result.checkedCount,count,summary);assert.equal(result.passed,true,summary);
   assert.equal(result.semanticVerified,false);
 }
 // Equal legitimate values are not confused with a swap.
 const one=analyzeLocalEvidence({...overviewInput,holdingValuesCzk:[100,0,-10]}).findings;
 const same=inspect("Největší pozice: 100 %. Tři největší: 100 %.",one);
 assert.equal(same.checkedCount,2);assert.equal(same.passed,true);
});

test("concentration rejects values borrowed from the other metric even though the numeric pool passes",()=>{
 for(const [summary,metric] of [
   ["Největší pozice: 85,5 %.","concentration-largest"],
   ["Největší kladná pozice tvoří 85,5 %.","concentration-largest"],
   ["Tři největší: 40 %.","concentration-top-three"],
   ["Tři největší pozice činí 40 %.","concentration-top-three"],
 ]){
   assert.equal(numbers(summary,overview).passed,true,summary);
   const result=inspect(summary,overview);
   assert.equal(result.checkedCount,1,summary);assert.equal(result.passed,false,summary);
   assert.deepEqual(result.rejected,[{metric,reason:"different-value"}]);
 }
 const swapped=inspect("Tři největší kladné pozice: 40 %. Největší pozice: 85,5 %.",overview);
 assert.equal(swapped.checkedCount,2);assert.equal(swapped.rejectedCount,2);
 const mixed=inspect("Největší pozice: 40 %. Tři největší: 40 %.",overview);
 assert.equal(mixed.checkedCount,2);
 assert.deepEqual(mixed.rejected,[{metric:"concentration-top-three",reason:"different-value"}]);
});

test("concentration cannot borrow an unavailable, missing, ambiguous or unrelated source",()=>{
 const foreign={...concentration,id:"other"};
 const unavailable=analyzeLocalEvidence({...overviewInput,holdingValuesCzk:[]}).findings;
 for(const evidence of [
   [foreign],
   [...unavailable,foreign],
   [{...concentration,detail:"Největší pozice: 40 %. Tři největší: 85,5 %."}],
   [{...concentration,detail:concentration.detail+" Největší kladná pozice: 40 %."}],
   [concentration,{...concentration}],
 ]){
   const summary="Největší pozice: 40 %.";
   assert.equal(numbers(summary,evidence).passed,true);
   const result=inspect(summary,evidence);
   assert.equal(result.checkedCount,1);assert.equal(result.passed,false);
   assert.deepEqual(result.rejected,[{metric:"concentration-largest",reason:"missing-source"}]);
 }
 const withoutTop=[{...concentration,detail:"Největší kladná pozice: 40 %."},foreign];
 assert.equal(numbers("Tři největší: 85,5 %.",withoutTop).passed,true);
 assert.deepEqual(inspect("Tři největší: 85,5 %.",withoutTop).rejected,[{metric:"concentration-top-three",reason:"missing-source"}]);
});

test("concentration bindings preserve multiple scopes and the existing routing knowledge catalog",()=>{
 const evidence=[...overview,...budget];
 const good=inspect("Příjmy jsou 10000 Kč. Tři největší pozice: 85,5 %. Největší pozice: 40 %.",evidence);
 assert.equal(good.checkedCount,3);assert.equal(good.passed,true);
 const wrong=inspect("Největší pozice: 10000 Kč. Příjmy jsou 40 %.",evidence);
 assert.equal(numbers("Největší pozice: 10000 Kč. Příjmy jsou 40 %.",evidence).passed,true);
 assert.equal(wrong.checkedCount,2);assert.equal(wrong.rejectedCount,2);
 assert.deepEqual(financialMetricCatalog(["concentration"]),[]);
 assert.deepEqual(buildFinancialKnowledge(overview).facts,[]);
 assert.deepEqual(financialMetricCatalog(["budget-totals","concentration"]),financialMetricCatalog(["budget-totals"]));
 assert.deepEqual(buildFinancialKnowledge(evidence).facts,buildFinancialKnowledge(budget).facts);
});

test("concentration guard remains lexical and leaves nonnumeric responses unchanged",()=>{
 for(const summary of ["Největší pozice vyžaduje kontrolu.","Tři největší pozice nejsou celým portfoliem.","Podklad nestačí k tomuto závěru."]){
   const result=inspect(summary,overview);
   assert.equal(result.checkedCount,0);assert.equal(result.passed,true);assert.equal(result.semanticVerified,false);
 }
 // An unrecognized paraphrase is still outside this deliberately finite grammar.
 const outside=inspect("Na jednu pozici připadá 85,5 %.",overview);
 assert.equal(outside.checkedCount,0);assert.equal(outside.passed,true);assert.equal(outside.semanticVerified,false);
});
