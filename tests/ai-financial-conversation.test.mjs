import test from "node:test";
import assert from "node:assert/strict";
import {planFinancialConversationTurn,buildFinancialConversationPreview} from "../lib/shared/ai-financial-conversation.ts";
import {planUnifiedAnalysis,buildUnifiedAnalysisPreview} from "../lib/shared/ai-unified-analysis.ts";
import {planFinancialQuestionBatch,hasExplicitBatchBoundary} from "../lib/shared/ai-financial-question-batch.ts";
import {buildFinancialQuestionBatchPreview} from "../lib/shared/ai-financial-question-batch-preview.ts";
import {planPositionFollowup,buildPositionFollowupPreview} from "../lib/shared/ai-position-followup.ts";
import {planBudgetFollowup,buildBudgetFollowupPreview} from "../lib/shared/ai-budget-followup.ts";
import {planPortfolioFollowup,buildPortfolioFollowupPreview} from "../lib/shared/ai-portfolio-followup.ts";
import {planGoalFollowup,buildGoalFollowupPreview} from "../lib/shared/ai-goal-followup.ts";
import {structuredBenchmarkCases} from "../scripts/build-ai-structured-benchmark.mjs";
import {runUnifiedChallenge} from "../scripts/benchmark-ai-unified-challenge.mjs";
const date="2026-12-05";
const fixtures=new Map(structuredBenchmarkCases().map(c=>[c.id,c.report]));
const reports={budget:fixtures.get("B01"),portfolio:fixtures.get("P01"),position:fixtures.get("S01"),goal:fixtures.get("G01")};
const poison=new Proxy({}, {get(){throw Error("unexpected access")},getOwnPropertyDescriptor(){throw Error("unexpected inspection")},ownKeys(){throw Error("unexpected enumeration")}});
const ctx=previousQuestion=>({previousQuestion,previousReferenceDate:date});
test("standalone canonical and derived questions ignore previous context and preserve original previews",()=>{
 for(const [q,confirmations] of [
 ["Hodnota portfolia?",{scope:"portfolio"}],
 ["Průměrné měsíční čisté výdaje od 2026-09 do 2026-11?",{}],
 ["Hodnota pozice VWCE na jeden kus?",{ticker:"VWCE"}]
 ]){
  const p=planFinancialConversationTurn(q,date,poison);
  assert.equal(p.status,"review",JSON.stringify(p));
  assert.equal(p.mode,"single");
  assert.deepEqual(p.single,planUnifiedAnalysis(q,date));
  assert.equal(p.requestCount,1);
  const a=buildFinancialConversationPreview(q,date,poison,{mode:"single",reports,confirmations});
  assert.deepEqual(a.preview,buildUnifiedAnalysisPreview(q,date,reports,confirmations));
  assert.equal(a.status,a.preview.status);
  assert.equal(a.executionAuthorized,false);
 }
});
test("both explicit batch boundary modes delegate without inheriting conversation context",()=>{
 const clauses=["Hodnota portfolia?","Výdaje za poslední 3 uzavřené měsíce?"];
 const reportSlots={0:{portfolio:reports.portfolio},1:{budget:reports.budget}};
 const declarations={0:{question:clauses[0],scope:"portfolio"},1:{question:clauses[1],scope:"budget"}};
 for(const q of [clauses.join(" "),clauses[0].slice(0,-1)+" a zároveň "+clauses[1]]){
  assert.equal(hasExplicitBatchBoundary(q),true);
  const p=planFinancialConversationTurn(q,date,poison);
  assert.equal(p.mode,"batch");
  assert.equal(p.requestCount,2);
  assert.deepEqual(p.batch,planFinancialQuestionBatch(q,date));
  const a=buildFinancialConversationPreview(q,date,poison,{mode:"batch",reportSlots,declarations});
  assert.equal(a.status,"values-review",JSON.stringify(a));
  assert.deepEqual(a.preview,buildFinancialQuestionBatchPreview(q,date,reportSlots,declarations));
 }
});
test("all four contextual families select one planner and preserve fresh declaration requirements",()=>{
 const cases=[
 ["position","Hodnota pozice VWCE?","A kolik mám kusů?",planPositionFollowup,buildPositionFollowupPreview,{scope:"position",ticker:"VWCE"}],
 ["budget","Výdaje za poslední 3 uzavřené měsíce?","A dary za stejné období?",planBudgetFollowup,buildBudgetFollowupPreview,{scope:"budget",from:"2026-09",until:"2026-12"}],
 ["portfolio","Hodnota portfolia?","A čisté vklady?",planPortfolioFollowup,buildPortfolioFollowupPreview,{scope:"portfolio"}],
 ["goal","Potřebný kapitál?","A zbývající kapitál do cíle?",planGoalFollowup,buildGoalFollowupPreview,{scope:"goal",goalContext:"same-user-current-czk-goal-comparison"}]
 ];
 for(const [family,prior,q,planner,builder,extra] of cases){
  const context=ctx(prior);
  const declaration={question:q,previousQuestion:prior,referenceDate:date,...extra};
  const p=planFinancialConversationTurn(q,date,context);
  assert.equal(p.status,"review",JSON.stringify(p));
  assert.equal(p.mode,"followup");
  assert.equal(p.followupFamily,family);
  assert.deepEqual(p.followup,planner(q,date,prior,date));
  const a=buildFinancialConversationPreview(q,date,context,{mode:"followup",reports,declaration});
  assert.ok(["value-review","values-review"].includes(a.status),JSON.stringify(a));
  assert.deepEqual(a.preview,builder(q,date,prior,date,reports,declaration));
  const blocked=buildFinancialConversationPreview(q,date,context,{mode:"followup",reports:poison});
  assert.equal(blocked.status,"blocked");
  assert.equal(blocked.preview.result,null);
 }
});
test("unresolved batch and contextual requests never fall back to canonical totals",()=>{
 for(const [q,context,mode] of [
 ["Výdaje? Nesrozumitelný dotaz?",null,"batch"],
 ["Výdaje? Hodnota portfolia",null,"batch"],
 ["Výdaje a zároveň nesrozumitelný dotaz?",null,"batch"],
 ["A čisté vklady?",null,"followup"],
 ["A čisté vklady?",ctx("Výdaje?"),"followup"],
 ["A čisté vklady?",{...ctx("Hodnota portfolia?"),previousReferenceDate:"2026-12-04"},"followup"],
 ["A čisté vklady? Hodnota portfolia?",ctx("Hodnota portfolia?"),"followup"],
 ["A čisté vklady?",Object.create(ctx("Hodnota portfolia?")),"followup"]
 ]){
  const a=buildFinancialConversationPreview(q,date,context,poison);
  assert.equal(a.status,"clarify",JSON.stringify(a));
  assert.equal(a.plan.attemptedMode,mode);
  assert.equal(a.plan.mode,null);
  assert.deepEqual(a.plan.requiredReports,[]);
  assert.equal(a.preview,null);
 }
 for(const q of ["A prodej VWCE.","Výdaje? Prodej VWCE?","Hodnota portfolia a pak ji prodej."]){
  const a=buildFinancialConversationPreview(q,date,poison,poison);
  assert.equal(a.status,"unsupported",JSON.stringify(a));
  assert.equal(a.preview,null);
 }
});
test("input mode and own declarations cannot accidentally authorize another route",()=>{
 const q="Hodnota portfolia?";
 const wrong={mode:"batch",reportSlots:poison,declarations:poison};
 const a=buildFinancialConversationPreview(q,date,null,wrong);
 assert.equal(a.status,"blocked");
 assert.equal(a.reason,"preview-mode-unconfirmed");
 assert.equal(a.preview,null);
 const inherited=buildFinancialConversationPreview(q,date,null,{mode:"single",reports:poison,confirmations:Object.create({scope:"portfolio"})});
 assert.equal(inherited.status,"blocked");
 assert.equal(inherited.preview.result,null);
 const missing=buildFinancialConversationPreview(q,date,null,Object.create({mode:"single",reports:poison,confirmations:{scope:"portfolio"}}));
 assert.equal(missing.reason,"preview-mode-unconfirmed");
});
test("all 253 frozen cases remain strict regressions",()=>{
 const r=runUnifiedChallenge();
 assert.equal(r.fixtureSha256,"71555f9723e89543945f4ac7825f16e30ffd780b34da30598d00694292ddd3b0");
 for(const [suite,count] of [["original",68],["challenge",40],["stress",48],["unified",57]]){
  assert.equal(r.prior[suite].passed,count);assert.equal(r.prior[suite].critical,0);
 }
 assert.equal(r.total.passed,40);assert.equal(r.total.critical,0);
});
