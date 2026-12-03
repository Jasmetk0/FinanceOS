import test from "node:test";
import assert from "node:assert/strict";
import {buildBudgetAnalysis} from "../lib/shared/ai-budget-evidence.ts";
import {parseLocalAnalysis,buildLocalQuestionHandoff,analyzeLocalEvidence} from "../lib/shared/local-analysis.ts";
import {approvedModelHandoff,requestsBudgetAnalysis} from "../lib/server/model-approval.ts";
const month={month:"2026-10",incomeCzk:1000,giftsCzk:100,interestCzk:20,cashbackCzk:-10,expensesCzk:800,netCzk:310};
const through="2026-12",date="2026-12-01T10:00:00Z",model="local:1";
const budget=buildBudgetAnalysis([month,{...month,month:"2026-12",incomeCzk:0,giftsCzk:0,interestCzk:0,cashbackCzk:0,expensesCzk:50,netCzk:-50}],through);
test("budget uses exact signed available summaries and discloses scope and missing months",()=>{
 const detail=budget.findings[0].detail;
 assert.equal(budget.findings[0].status,"observed");
 assert.deepEqual(parseLocalAnalysis(budget,budget.schema),budget);
 assert.throws(()=>parseLocalAnalysis(budget));
 assert.match(detail,/2026-10, 2026-12/);
 assert.match(detail,/Příjmy celkem.*1\s110,00 Kč/);
 assert.match(detail,/cashback: -10,00 Kč/);
 assert.match(detail,/výdaje po refundacích: 850,00 Kč/);
 assert.match(detail,/Čisté cash flow: 260,00 Kč/);
 assert.match(detail,/Míra úspor: 23,4 %/);
 assert.match(detail,/Chybějící měsíce nejsou nuly/);
});
test("budget withholds invalid data and distinguishes missing records from zero",()=>{
 for(const months of [[],[{...month,month:"2026-13"}],[{...month,month:"2027-01"}],[month,month],[{...month,netCzk:NaN}],[{...month,incomeCzk:Infinity}],[{...month,incomeCzk:1e100}]]){
   const f=buildBudgetAnalysis(months,through).findings[0];assert.equal(f.status,"unavailable");
 }
 const zero=buildBudgetAnalysis([{month:"2026-12",incomeCzk:0,giftsCzk:0,interestCzk:0,cashbackCzk:0,expensesCzk:0,netCzk:0}],through).findings[0];
 assert.equal(zero.status,"observed");assert.match(zero.detail,/0,00 Kč/);assert.match(zero.detail,/Míra úspor není doložena/);
});
test("budget scope requires exact explicit marker, evidence and current report",()=>{
 const handoff=buildLocalQuestionHandoff(budget,"budget",date,"Kolik jsem ušetřil?");
 assert.equal(handoff.reportSchema,budget.schema);assert.deepEqual(handoff.evidence,budget.findings);
 assert.equal(buildLocalQuestionHandoff(budget,"risk",date,"Otázka"),null);
 const body={model,confirmed:true,handoff:JSON.stringify(handoff,null,2)};
 assert.equal(requestsBudgetAnalysis(body),true);assert.deepEqual(approvedModelHandoff(body,model,budget),handoff);
 const changed=buildBudgetAnalysis([{...month,incomeCzk:2000,netCzk:1310}],through);
 assert.equal(approvedModelHandoff(body,model,changed),null);
 const v1=analyzeLocalEvidence({holdingValuesCzk:[],accountCount:0,staleAccountCount:0,unreconciledAccountCount:0,unclassifiedFlowCount:0,performanceAccountCount:0,performanceStaleCount:0,recentMonths:[]});
 assert.equal(buildLocalQuestionHandoff(v1,"budget",date),null);
 assert.equal(approvedModelHandoff(body,model,v1),null);
 const {reportSchema,...without}=handoff;void reportSchema;
 const tampered={...body,handoff:JSON.stringify(without,null,2)};
 assert.equal(requestsBudgetAnalysis(tampered),false);assert.equal(approvedModelHandoff(tampered,model,budget),null);
 assert.throws(()=>parseLocalAnalysis({...budget,schema:v1.schema}));
});
