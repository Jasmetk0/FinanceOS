import test from "node:test";
import assert from "node:assert/strict";
import {buildLocalAnswerPreview} from "../lib/shared/ai-local-answer.ts";
import {buildBudgetAnalysis} from "../lib/shared/ai-budget-evidence.ts";
import {buildPositionAnalysis} from "../lib/shared/ai-position-evidence.ts";
import {buildPortfolioAnalysis} from "../lib/shared/ai-portfolio-evidence.ts";

const budget=()=>buildBudgetAnalysis([{month:"2026-10",incomeCzk:10000,giftsCzk:1000,interestCzk:50,cashbackCzk:100,expensesCzk:7000.25,netCzk:4149.75}],"2026-10").findings;
const position=(value,quantity,pnl)=>buildPositionAnalysis("TEST",{assetCount:1,holdingCount:1,valueCount:value===null?0:1,valueCzk:value,quantityCount:quantity===null?0:1,quantity,pnlCount:pnl===null?0:1,pnlCzk:pnl}).findings;

test("highlights only canonical scoped values and retains entire evidence",()=>{
 const evidence=budget();
 const a=buildLocalAnswerPreview("Celkové příjmy, výdaje a úroky?", "budget",evidence);
 assert.equal(a.mode,"metric-highlight");
 assert.deepEqual(a.facts.map(f=>[f.id,f.value,f.unit]),[["budget-gross","11150","CZK"],["budget-interest","50","CZK"],["budget-expenses","7000.25","CZK"]]);
 assert.deepEqual(a.evidence,evidence);
 assert.notEqual(a.evidence[0],evidence[0]);
 assert.equal(a.modelUsed,false);
 assert.equal(a.semanticVerified,false);
 assert.equal(a.executionAuthorized,false);
});
test("zero and missing values stay distinct; amounts in question are not used",()=>{
 const a=buildLocalAnswerPreview("Hodnota pozice, počet kusů a nerealizovaný zisk 999999 Kč?", "position",position(0,null,-400.25));
 const facts=Object.fromEntries(a.facts.map(f=>[f.id,f]));
 assert.equal(facts["position-value"].value,"0");
 assert.equal(facts["position-quantity"].availability,"unavailable");
 assert.equal(facts["position-quantity"].value,null);
 assert.equal(facts["position-pnl"].value,"-400.25");
 assert.ok(!JSON.stringify(a.facts).includes("999999"));
});
test("fallback is a scoped overview, never an invented answer",()=>{
 const evidence=budget();
 const a=buildLocalAnswerPreview("Jaká je hodnota pozice?", "budget",evidence);
 assert.equal(a.mode,"scope-overview");assert.deepEqual(a.facts,[]);assert.deepEqual(a.evidence,evidence);
 assert.throws(()=>buildLocalAnswerPreview("Výdaje?", "portfolio",evidence));
 assert.throws(()=>buildLocalAnswerPreview("Výdaje?", "budget",[...evidence,...evidence]));
 assert.throws(()=>buildLocalAnswerPreview("", "budget",evidence));
});
test("portfolio caveats remain even if other metric is highlighted",()=>{
 const report=buildPortfolioAnalysis({accountCount:1,accountsWithoutCapitalEvidence:0,staleValuationCount:0,unclassifiedFlowCount:1,currentValueCzk:25000,depositsCzk:22000,withdrawalsCzk:2000,netContributedCzk:20000,externalRewardsCzk:1000,performanceExternalCapitalCzk:21000,estimatedProfitCzk:4000,simpleReturnPct:4000/21000*100,performanceStatus:"complete"});
 const a=buildLocalAnswerPreview("Hodnota portfolia?", "portfolio",report.findings);
 assert.equal(a.facts[0].value,"25000");
 assert.deepEqual(a.evidence,report.findings);
 assert.equal(a.evidence.length,2);
});
