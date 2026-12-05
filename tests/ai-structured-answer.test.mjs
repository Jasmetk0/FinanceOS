import test from "node:test";
import assert from "node:assert/strict";
import {buildStructuredAnswerPreview} from "../lib/shared/ai-structured-answer.ts";
import {buildBudgetAnalysis} from "../lib/shared/ai-budget-evidence.ts";
import {buildPositionAnalysis} from "../lib/shared/ai-position-evidence.ts";
import {buildPortfolioAnalysis} from "../lib/shared/ai-portfolio-evidence.ts";
import {buildGoalAnalysis} from "../lib/shared/ai-goal-evidence.ts";
const date="2026-12-05",route=id=>({summary:"intent-routing-v1",evidenceIds:[id]});
const answer=(q,id,report,ticker=null)=>buildStructuredAnswerPreview(q,date,route(id),report,ticker);
const budget=months=>buildBudgetAnalysis(months.map(month=>({month,incomeCzk:10000.25,giftsCzk:1000,interestCzk:50,cashbackCzk:100,expensesCzk:7000.25,netCzk:4150})),"2026-12");
const position=(symbol="AAPL")=>buildPositionAnalysis(symbol,{assetCount:1,holdingCount:1,quantityCount:0,quantity:null,valueCount:1,valueCzk:0,pnlCount:1,pnlCzk:-42.25});
const portfolio=()=>buildPortfolioAnalysis({accountCount:1,accountsWithoutCapitalEvidence:0,staleValuationCount:1,unclassifiedFlowCount:0,currentValueCzk:12000,depositsCzk:10000,withdrawalsCzk:0,netContributedCzk:10000,externalRewardsCzk:0,performanceExternalCapitalCzk:10000,estimatedProfitCzk:2000,simpleReturnPct:20,performanceStatus:"partial"});

test("exact requested metrics only, canonical decimal strings and caveats",()=>{
 const a=answer("Celkové příjmy a výdaje za říjen 2026 v Kč?","budget",budget(["2026-10"]));
 assert.equal(a.status,"values-review");
 assert.equal(a.returnedValueCount,2);
 assert.deepEqual(a.rows.map(r=>[r.id,r.value,r.unit]),[["budget-gross","11150.25","CZK"],["budget-expenses","7000.25","CZK"]]);
 assert.equal(a.executionAuthorized,false);
 assert.equal(a.completeCoverageVerified,false);
 assert.equal(a.sourceAuthenticityVerified,false);
 assert.equal(a.modelUsed,false);
 assert.equal(a.requiresUserConfirmation,true);
 assert.ok(a.caveats.length>0);
 assert.ok(!JSON.stringify(a).includes("4150"));
});
test("partial evidence preserves zero and missing independently",()=>{
 const a=answer("Hodnota pozice a počet kusů?","position",position(),"AAPL");
 assert.equal(a.status,"partial-review");
 assert.equal(a.returnedValueCount,1);
 assert.deepEqual(a.rows.map(r=>[r.id,r.value,r.state]),[["position-value","0","recorded-value"],["position-quantity",null,"unavailable"]]);
 assert.equal(a.rows[0].findingStatus,"attention");
 assert.equal(answer("Nerealizovaný výsledek?","position",position(),"AAPL").rows[0].value,"-42.25");
 const b=answer("Počet kusů?","position",position(),"AAPL");
 assert.equal(b.status,"no-values");
 assert.equal(b.rows[0].value,null);
});
test("period mismatch, gaps, currency ambiguity, and unconfirmed ticker withhold all values",()=>{
 for(const a of [
  answer("Výdaje za říjen 2026?","budget",budget(["2026-09","2026-10"])),
  answer("Výdaje za posledních 3 uzavřených měsíců?","budget",budget(["2026-09","2026-11"])),
  answer("Výdaje za prosinec 2026?","budget",budget(["2026-12"])),
  answer("Výdaje v EUR?","budget",budget(["2026-10"])),
  answer("Výdaje v %?","budget",budget(["2026-10"])),
  answer("Hodnota pozice?","position",position()),
  answer("Hodnota pozice?","position",position("MSFT"),"AAPL")
 ]){
  assert.ok(["blocked","clarify"].includes(a.status));
  assert.equal(a.returnedValueCount,0);
  assert.ok(a.rows.every(r=>r.value===null&&r.state==="withheld"));
 }
});
test("source attention, unavailable portfolio profit and goal inputs stay explicit",()=>{
 const a=answer("Hodnota portfolia a investiční zisk?","portfolio",portfolio());
 assert.equal(a.status,"partial-review");
 assert.deepEqual(a.rows.map(r=>[r.id,r.value,r.findingStatus]),[["portfolio-value","12000","attention"],["portfolio-profit",null,"unavailable"]]);
 assert.ok(a.rows[1].explanation.includes("nulový"));
 const goal=buildGoalAnalysis(date,{birthDate:null,targetAge:50,targetMonthlyIncomeCzk:10000,withdrawalRatePct:null});
 const b=answer("Cílový měsíční příjem a potřebný kapitál?","goal",goal);
 assert.equal(b.status,"partial-review");
 assert.deepEqual(b.rows.map(r=>[r.id,r.value,r.origin]),[["goal-income","10000","declared"],["goal-capital",null,"calculated"]]);
});
test("negation, abstention and malformed scope cannot leak report values",()=>{
 const a=answer("Ne celkové příjmy, jen výdaje.","budget",budget(["2026-10"]));
 assert.deepEqual(a.rows.map(r=>[r.id,r.value]),[["budget-expenses","7000.25"]]);
 assert.ok(!JSON.stringify(a).includes("11150.25"));
 for(const id of ["clarify","unsupported"]){
  const r=answer("Výdaje?",id,{arbitrary:true});assert.equal(r.status,id);assert.deepEqual(r.rows,[]);
 }
 assert.throws(()=>answer("Výdaje?","budget",position()));
 assert.equal(answer("Výdaje?","budget",null).returnedValueCount,0);
});
