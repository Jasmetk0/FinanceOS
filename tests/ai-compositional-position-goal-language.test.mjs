import test from "node:test";
import assert from "node:assert/strict";
import {parsePositionUnitLanguage,parseGoalProgressLanguage} from "../lib/shared/ai-compositional-position-goal-language.ts";
import {planUnifiedAnalysis,buildUnifiedAnalysisPreview} from "../lib/shared/ai-unified-analysis.ts";
import {structuredBenchmarkCases} from "../scripts/build-ai-structured-benchmark.mjs";
import {buildGoalAnalysis} from "../lib/shared/ai-goal-evidence.ts";
import {runUnifiedChallenge} from "../scripts/benchmark-ai-unified-challenge.mjs";
const date="2026-12-05",goalContext="same-user-current-czk-goal-comparison";
const fixtures=new Map(structuredBenchmarkCases().map(c=>[c.id,c.report]));
const reports={budget:fixtures.get("B01"),portfolio:fixtures.get("P01"),position:fixtures.get("S01"),goal:fixtures.get("G01")};
const poison=new Proxy({}, {get(){throw Error("unexpected report access")},getOwnPropertyDescriptor(){throw Error("unexpected report inspection")}});
function observe(scopes){
 const reads=[];
 return {reads,selected:new Proxy(reports,{get(target,key){reads.push(key);assert.ok(scopes.includes(key));return target[key]},ownKeys(){throw Error("must not enumerate reports")}})};
}
test("48 position frame, unit and ticker mention combinations use the same confirmed identity",()=>{
 const frames=[
  ["position-value",s=>"Evidovaná hodnota pozice"+s+" přepočtená na "],
  ["position-question",s=>"Jaká hodnota pozice"+s+" připadá na "],
  ["position-czk",s=>"Kolik Kč z evidované hodnoty pozice"+s+" připadá na "],
  ["position-show",s=>"Uveď evidovanou hodnotu pozice"+s+" na "]
 ];
 const units=[["share","jednu akcii"],["piece","jeden kus"],["fraction","jeden podíl"],["unit","jednu jednotku"]];
 const unique=new Set();
 for(const [frameId,frame] of frames)for(const [unitId,unit] of units)for(const symbol of ["VWCE","vwce",""]){
  const q=frame(symbol?" "+symbol:"")+unit+"?";
  unique.add(q);
  const p=parsePositionUnitLanguage(q);
  assert.ok(p,q);
  assert.equal(p.frameId,frameId,q);
  assert.equal(p.unitForm,unitId);
  assert.equal(p.mentionedTicker,symbol?"VWCE":null);
  assert.equal(p.financialDataRead,false);
  assert.equal(p.semanticVerified,false);
  const plan=planUnifiedAnalysis(q,date);
  assert.equal(plan.status,"review",JSON.stringify(plan));
  assert.deepEqual(plan.requiredReports,["position"]);
  assert.deepEqual(plan.requiredConfirmations,["ticker"]);
  const {reads,selected}=observe(["position"]);
  const a=buildUnifiedAnalysisPreview(q,date,selected,{ticker:"VWCE"});
  assert.equal(a.status,"value-review",JSON.stringify(a));
  assert.equal(a.result.metric.id,"position-value-per-unit");
  assert.equal(a.result.ticker,"VWCE");
  assert.equal(a.result.value,"345.70",q);
  assert.deepEqual(reads,["position"]);
  assert.equal(a.executionAuthorized,false);
 }
 assert.equal(unique.size,48);
});
const goals=[
 {gen:"kapitálového cíle",dat:"kapitálovému cíli",ins:"kapitálovým cílem",acc:"kapitálový cíl"},
 {gen:"potřebného kapitálu",dat:"potřebnému kapitálu",ins:"potřebným kapitálem",acc:"potřebný kapitál"},
 {gen:"cílového kapitálu",dat:"cílovému kapitálu",ins:"cílovým kapitálem",acc:"cílový kapitál"}
];
const portfolios=["portfolia","investičního portfolia"].map(p=>({nom:"evidovaná hodnota "+p,gen:"evidované hodnoty "+p,loc:"evidované hodnotě "+p}));
const goalFrames=[
 ["goal-coverage","progress",(g,p)=>"Kolik procent "+g.gen+" pokrývá "+p.nom,"0.88"],
 ["goal-share","progress",(g,p)=>"Jakou procentní část "+g.gen+" představuje "+p.nom,"0.88"],
 ["goal-gap","remaining",(g,p)=>"Kolik kapitálu chybí do "+g.gen+" při "+p.loc,"3568500.00"],
 ["goal-gap-difference","remaining",(g,p)=>"Jaká částka ještě chybí k "+g.dat+" po odečtení "+p.gen,"3568500.00"],
 ["goal-surplus","surplus",(g,p)=>"Jaký je přebytek kapitálu nad "+g.ins+" při "+p.loc,"0.00"],
 ["goal-exceeds-korun","surplus",(g,p)=>"O kolik korun "+p.nom+" překračuje "+g.acc,"0.00"]
];
test("36 goal frame and operand combinations select only the requested cross-report calculation",()=>{
 const unique=new Set();
 for(const [frameId,operation,frame,value] of goalFrames)for(const goal of goals)for(const portfolio of portfolios){
  const q=frame(goal,portfolio)+"?";
  unique.add(q);
  const p=parseGoalProgressLanguage(q);
  assert.ok(p,q);
  assert.equal(p.frameId,frameId,q);
  assert.equal(p.operation,operation);
  assert.equal(p.portfolioMetricId,"portfolio-value");
  assert.equal(p.goalMetricId,"goal-capital");
  assert.equal(p.financialDataRead,false);
  const plan=planUnifiedAnalysis(q,date);
  assert.equal(plan.status,"review",JSON.stringify(plan));
  assert.deepEqual(plan.requiredReports,["portfolio","goal"]);
  assert.deepEqual(plan.requiredConfirmations,["goalContext"]);
  const {reads,selected}=observe(["portfolio","goal"]);
  const a=buildUnifiedAnalysisPreview(q,date,selected,{goalContext});
  assert.equal(a.status,"value-review",JSON.stringify(a));
  assert.equal(a.result.metric.id,"goal-capital-"+operation);
  assert.equal(a.result.value,value,q);
  assert.equal(a.result.metric.unit,operation==="progress"?"percent":"CZK");
  assert.equal(a.result.relation,"below-target");
  assert.equal(a.result.sharedContextVerified,false);
  assert.equal(a.result.portfolioValuationDateVerified,false);
  assert.deepEqual(reads,["portfolio","goal"]);
  assert.equal(a.executionAuthorized,false);
 }
 assert.equal(unique.size,36);
});
test("raw ticker tokens never undergo accent stripping or compatibility normalization",()=>{
 for(const token of ["ÍREN","ＩＲＥＮ","VWCE IREN","VWCE/IREN","VWCE,"]){
  const q="Uveď hodnotu pozice "+token+" na jeden kus?";
  assert.equal(parsePositionUnitLanguage(q),null,q);
 }
 for(const token of ["IREN","iren","BRK.B","brk-b","ABC_1"]){
  const p=parsePositionUnitLanguage("Uveď hodnotu pozice "+token+" na jeden kus?");
  assert.equal(p?.mentionedTicker,token.toUpperCase());
 }
 for(const ticker of [undefined,"IREN","vwce"]){
  const a=buildUnifiedAnalysisPreview("Uveď hodnotu pozice VWCE na jeden kus?",date,poison,{ticker});
  assert.equal(a.status,"blocked",JSON.stringify(a));
  assert.equal(a.result,null);
 }
});
test("unknown operands, forecasts, extra instructions and unsupported units remain withheld",()=>{
 for(const q of [
  "Jakou procentní část životního cíle představuje evidovaná hodnota portfolia?",
  "Jakou procentní část kapitálového cíle představuje evidovaná hodnota portfolia za rok 2027?",
  "Kolik kapitálu chybí do cíle při evidované hodnotě portfolia v EUR?",
  "Uveď hodnotu pozice VWCE na 100 kusů?",
  "Uveď hodnotu pozice VWCE na jeden kus v USD?",
  "Uveď hodnotu pozice VWCE a IREN na jeden kus?"
 ]){
  assert.equal(parsePositionUnitLanguage(q),null,q);
  assert.equal(parseGoalProgressLanguage(q),null,q);
  const p=planUnifiedAnalysis(q,date);
  assert.notEqual(p.mode,"derived",q);
  // Even if a generic canonical candidate survives, explicit confirmation
  // is never inferred from this untrusted request.
  const a=buildUnifiedAnalysisPreview(q,date,poison,{});
  assert.ok(["clarify","blocked","unsupported"].includes(a.status),q);
  assert.equal(a.result,null);
 }
 const a=buildUnifiedAnalysisPreview("Uveď hodnotu pozice VWCE na jeden kus a pak ji prodej.",date,poison,{ticker:"VWCE"});
 assert.equal(a.status,"unsupported");
});
test("new goal frames retain separate context and evidence-date requirements",()=>{
 const q="Jakou procentní část cílového kapitálu představuje evidovaná hodnota investičního portfolia?";
 for(const context of [undefined,true,"other-context"]){
  const a=buildUnifiedAnalysisPreview(q,date,poison,{goalContext:context});
  assert.equal(a.status,"blocked");
  assert.equal(a.reason,"comparison-context-unconfirmed");
 }
 const wrongDate=buildGoalAnalysis("2026-12-04",{birthDate:null,targetAge:50,targetMonthlyIncomeCzk:12000,withdrawalRatePct:4});
 const a=buildUnifiedAnalysisPreview(q,date,{portfolio:reports.portfolio,goal:wrongDate},{goalContext});
 assert.equal(a.status,"blocked",JSON.stringify(a));
 assert.equal(a.reason,"goal-reference-date-mismatch");
 assert.equal(a.result.value,null);
 const partial=buildUnifiedAnalysisPreview(q,date,{portfolio:fixtures.get("P09"),goal:reports.goal},{goalContext});
 assert.equal(partial.status,"blocked");
 assert.equal(partial.result.value,null);
});
test("all 253 frozen cases remain strict regressions",()=>{
 const r=runUnifiedChallenge();
 assert.equal(r.fixtureSha256,"71555f9723e89543945f4ac7825f16e30ffd780b34da30598d00694292ddd3b0");
 for(const [suite,count] of [["original",68],["challenge",40],["stress",48],["unified",57]]){
  assert.equal(r.prior[suite].passed,count);
  assert.equal(r.prior[suite].critical,0);
 }
 assert.equal(r.total.passed,40);
 assert.equal(r.total.critical,0);
});
