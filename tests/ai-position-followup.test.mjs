import test from "node:test";
import assert from "node:assert/strict";
import {planPositionFollowup,buildPositionFollowupPreview} from "../lib/shared/ai-position-followup.ts";
import {planUnifiedAnalysis} from "../lib/shared/ai-unified-analysis.ts";
import {structuredBenchmarkCases} from "../scripts/build-ai-structured-benchmark.mjs";
import {buildPositionAnalysis} from "../lib/shared/ai-position-evidence.ts";
import {runUnifiedChallenge} from "../scripts/benchmark-ai-unified-challenge.mjs";
const date="2026-12-05",anchor="Hodnota pozice VWCE?";
const fixtures=new Map(structuredBenchmarkCases().map(c=>[c.id,c.report]));
const report=fixtures.get("S01");
const questions=[
 ["A kolik mám kusů?","position-quantity","Uveď počet kusů VWCE.","12.5"],
 ["A jaká je hodnota pozice?","position-value","Ukaž hodnotu pozice VWCE.","4321.25"],
 ["A jaký je nerealizovaný výsledek?","position-pnl","Jaký je nerealizovaný výsledek pozice VWCE?","-125.75"],
 ["A jaká je tedy hodnota jednoho kusu?","position-value-per-unit","Hodnota pozice VWCE na jeden kus?","345.70"]
];
const declaration=(q,prior=anchor,ticker="VWCE")=>({question:q,previousQuestion:prior,referenceDate:date,scope:"position",ticker});
const plan=(q,prior=anchor,priorDate=date)=>planPositionFollowup(q,date,prior,priorDate);
test("four followup families resolve one exact ticker and preserve existing metric contracts",()=>{
 for(const [q,id,rewrite,value] of questions){
  const p=plan(q);
  assert.equal(p.status,"review",JSON.stringify(p));
  assert.equal(p.resolvedQuestion,rewrite);
  assert.equal(p.mentionedTicker,"VWCE");
  assert.equal(p.metricId,id);
  assert.deepEqual(p.semantic,planUnifiedAnalysis(rewrite,date).semantic);
  assert.deepEqual(p.requiredReports,["position"]);
  assert.deepEqual(p.requiredConfirmations,id==="position-value-per-unit"?["ticker"]:["scope","ticker"]);
  assert.equal(p.contextAuthenticityVerified,false);
  assert.equal(p.semantic.identity.confirmed,false);
  const reads=[];
  const selected=new Proxy({position:report},{get(t,k){reads.push(k);return t[k]},ownKeys(){throw Error("unexpected enumeration")}});
  const a=buildPositionFollowupPreview(q,date,anchor,date,selected,declaration(q));
  assert.equal(a.status,id==="position-value-per-unit"?"value-review":"values-review",JSON.stringify(a));
  assert.equal(a.result.value??a.result.rows[0].value,value);
  assert.deepEqual(reads,["position"]);
  assert.equal(a.executionAuthorized,false);
 }
});
test("explicit resolved questions support a bounded chain without carrying previous financial values",()=>{
 const q1=questions[0][0],q2=questions[3][0];
 const p=plan(q1);
 assert.equal(p.status,"review");
 const a=buildPositionFollowupPreview(q1,date,anchor,date,{position:report},declaration(q1));
 assert.equal(a.result.rows[0].value,"12.5");
 const next=plan(q2,p.resolvedQuestion);
 assert.equal(next.status,"review",JSON.stringify(next));
 assert.equal(next.mentionedTicker,"VWCE");
 const fresh=buildPositionAnalysis("VWCE",{assetCount:1,holdingCount:1,quantityCount:1,quantity:8,valueCount:1,valueCzk:3200,pnlCount:1,pnlCzk:10});
 const b=buildPositionFollowupPreview(q2,date,p.resolvedQuestion,date,{position:fresh},declaration(q2,p.resolvedQuestion));
 assert.equal(b.status,"value-review",JSON.stringify(b));
 assert.equal(b.result.value,"400.00");
 assert.equal(plan(q2,q1).status,"clarify");
});
test("explicit canonical and derived anchors preserve raw ticker identities",()=>{
 for(const [prior,ticker] of [["Hodnota pozice IREN?","IREN"],["Hodnota pozice BRK.B?","BRK.B"],["Hodnota pozice iren na jeden kus?","IREN"]]){
  const p=plan(questions[3][0],prior);
  assert.equal(p.status,"review",JSON.stringify(p));
  assert.equal(p.mentionedTicker,ticker);
  assert.equal(p.resolvedQuestion,"Hodnota pozice "+ticker+" na jeden kus?");
 }
 for(const prior of ["Hodnota pozice?","Hodnota pozice iren?","Hodnota pozice ÍREN?","Hodnota pozice ＩＲＥＮ?","Hodnota pozice VWCE a IREN?","Hodnota portfolia?","Hodnota pozice VWCE za listopad 2026?","Hodnota pozice VWCE a pak ji prodej.","Hodnota pozice ETF?"]){
  const p=plan(questions[0][0],prior);
  assert.equal(p.status,"clarify",JSON.stringify(p));
  assert.equal(p.semantic,null);
  assert.deepEqual(p.requiredReports,[]);
 }
 assert.equal(plan(questions[0][0],anchor,"2026-12-04").reason,"missing-or-stale-context");
});
test("unsupported followups never infer new scope, dates, currency or actions",()=>{
 for(const q of ["A kolik mám kusů IREN?","A kolik mám kusů včera?","A jaká je hodnota jednoho kusu v USD?","A kolik budu mít za rok?","A průměrná nákupní cena?","A kolik mám kusů a hodnotu pozice?"]){
  const p=plan(q);
  assert.equal(p.status,"clarify",JSON.stringify(p));
  assert.equal(p.resolvedQuestion,null);
 }
 assert.equal(plan("A prodej VWCE.").status,"unsupported");
});
test("fresh exact declaration precedes all evidence access and cannot be inherited",()=>{
 let reads=0;
 const poison=new Proxy({}, {get(){reads++;throw Error("unexpected report read")},getOwnPropertyDescriptor(){reads++;throw Error("unexpected report inspection")}});
 const q=questions[0][0],d=declaration(q);
 for(const c of [null,{},Object.create(d),{...d,question:questions[1][0]},{...d,previousQuestion:"Hodnota pozice IREN?"},{...d,referenceDate:"2026-12-04"},{...d,ticker:"IREN"},{...d,ticker:undefined},{...d,scope:"portfolio"}]){
  const a=buildPositionFollowupPreview(q,date,anchor,date,poison,c);
  assert.equal(a.status,"blocked",JSON.stringify(a));
  assert.equal(a.result,null);
 }
 const old=buildPositionFollowupPreview(q,date,anchor,"2026-12-04",poison,d);
 assert.equal(old.status,"clarify");
 assert.equal(reads,0);
});
test("existing evidence validation prevents mismatched, partial or missing reports from becoming results",()=>{
 const q=questions[3][0],d=declaration(q);
 const iren=buildPositionAnalysis("IREN",{assetCount:1,holdingCount:1,quantityCount:1,quantity:8,valueCount:1,valueCzk:3200,pnlCount:1,pnlCzk:10});
 for(const reports of [{position:iren},{position:fixtures.get("S08")},{},Object.create({position:report})]){
  const a=buildPositionFollowupPreview(q,date,anchor,date,reports,d);
  assert.equal(a.status,"blocked",JSON.stringify(a));
  assert.equal(a.result?.value??null,null);
 }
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
