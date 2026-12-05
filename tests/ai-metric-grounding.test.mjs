import test from "node:test";
import assert from "node:assert/strict";
import {inspectFinancialMetricGrounding as inspect} from "../lib/server/ai-metric-grounding.ts";
import {inspectFinancialNumberGrounding as numbers} from "../lib/server/ai-numeric-grounding.ts";
import {buildBudgetAnalysis} from "../lib/shared/ai-budget-evidence.ts";
import {buildPortfolioAnalysis} from "../lib/shared/ai-portfolio-evidence.ts";
import {buildPositionAnalysis} from "../lib/shared/ai-position-evidence.ts";
import {buildGoalAnalysis} from "../lib/shared/ai-goal-evidence.ts";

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
