import test from "node:test";
import assert from "node:assert/strict";
import {inspectFinancialAvailabilityGrounding as inspect} from "../lib/server/ai-metric-grounding.ts";
import {buildPositionAnalysis} from "../lib/shared/ai-position-evidence.ts";
import {buildBudgetAnalysis} from "../lib/shared/ai-budget-evidence.ts";
import {buildGoalAnalysis} from "../lib/shared/ai-goal-evidence.ts";

const position=(value,quantity,pnl)=>buildPositionAnalysis("TEST",{assetCount:1,holdingCount:1,valueCount:value===null?0:1,valueCzk:value,quantityCount:quantity===null?0:1,quantity,pnlCount:pnl===null?0:1,pnlCzk:pnl}).findings;

test("missing and known position fields are independently bound",()=>{
 const missing=position(null,null,400);
 const bad=inspect("Celková hodnota pozice je doložena.",missing);
 assert.equal(bad.passed,false);
 assert.deepEqual(bad.rejected,[{metric:"position-value",claimed:"available",source:"unavailable",contradiction:true}]);
 assert.equal(inspect("Počet kusů je znám.",missing).passed,false);
 assert.equal(inspect("Nerealizovaný výsledek je doložen.",missing).passed,true);
 assert.equal(inspect("Hodnota pozice není doložena.",missing).passed,true);
 const known=position(3000,3.25,null);
 assert.equal(inspect("Hodnota pozice je doložena. Počet kusů je znám.",known).checkedCount,2);
 assert.equal(inspect("Počet kusů není doložen.",known).passed,false);
 assert.equal(inspect("Nerealizovaný výsledek je doložen.",known).passed,false);
});
test("zero and negative available values do not become missing",()=>{
 const known=position(0,0,-200);
 for(const summary of ["Hodnota pozice není známa.","Počet kusů je nedoložen.","Nerealizovaný výsledek není doložen."]){
   assert.equal(inspect(summary,known).passed,false,summary);
 }
});
test("budget and goal explicit missing fields use real projector labels",()=>{
 const budget=buildBudgetAnalysis([{month:"2026-10",incomeCzk:0,giftsCzk:0,interestCzk:0,cashbackCzk:0,expensesCzk:100,netCzk:-100}],"2026-10").findings;
 assert.equal(inspect("Míra úspor je doložena.",budget).passed,false);
 assert.equal(inspect("Výdaje jsou doloženy.",budget).passed,true);
 const goal=buildGoalAnalysis("2026-12-01",{birthDate:null,targetAge:50,targetMonthlyIncomeCzk:10000,withdrawalRatePct:null}).findings;
 assert.equal(inspect("Roční míra výběru je známa.",goal).passed,false);
 assert.equal(inspect("Potřebný kapitál je doložen.",goal).passed,false);
 assert.equal(inspect("Měsíční cíl je doložen.",goal).passed,true);
});
test("unknown source grammar and nonassertions never become semantic decisions",()=>{
 const missing=position(null,null,null);
 for(const summary of ["Je hodnota pozice doložena?","Hodnota pozice je doložena jen částečně.","Není pravda, že hodnota pozice je doložena.","Hodnota pozice je doložena?"]){
   const r=inspect(summary,missing);assert.equal(r.checkedCount,0,summary);assert.equal(r.semanticVerified,false);
 }
 const unfamiliar=[{...missing[0],status:"attention",detail:"Jiný formát podkladu."},missing[1]];
 const r=inspect("Hodnota pozice je doložena.",unfamiliar);
 assert.equal(r.checkedCount,1);assert.equal(r.unknownSourceCount,1);assert.equal(r.passed,true);
});
