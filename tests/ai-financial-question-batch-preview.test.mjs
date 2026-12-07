import test from "node:test";
import assert from "node:assert/strict";
import {buildFinancialQuestionBatchPreview} from "../lib/shared/ai-financial-question-batch-preview.ts";
import {structuredBenchmarkCases} from "../scripts/build-ai-structured-benchmark.mjs";
import {buildPositionAnalysis} from "../lib/shared/ai-position-evidence.ts";
import {runUnifiedChallenge} from "../scripts/benchmark-ai-unified-challenge.mjs";
const date="2026-12-05",goalContext="same-user-current-czk-goal-comparison";
const fixtures=new Map(structuredBenchmarkCases().map(c=>[c.id,c.report]));
const clauses=["Hodnota portfolia a investiční zisk?","Měsíční průměr čistých výdajů od 2026-09 do 2026-11?","Kolik kapitálu chybí do cíle při evidované hodnotě portfolia?","Hodnota pozice VWCE na jeden kus?"];
const question=clauses.join(" ");
const declarations={0:{question:clauses[0],scope:"portfolio"},1:{question:clauses[1]},2:{question:clauses[2],goalContext},3:{question:clauses[3],ticker:"VWCE"}};
const reports={0:{portfolio:fixtures.get("P01")},1:{budget:fixtures.get("B01")},2:{portfolio:fixtures.get("P01"),goal:fixtures.get("G01")},3:{position:fixtures.get("S01")}};
const poison=new Proxy({}, {get(){throw Error("unexpected report access")},getOwnPropertyDescriptor(){throw Error("unexpected report inspection")},ownKeys(){throw Error("unexpected enumeration")}});
const run=(q=question,r=reports,c=declarations)=>buildFinancialQuestionBatchPreview(q,date,r,c);
test("four isolated clauses produce five requests and only read selected report slots",()=>{
 const reads=[];
 const inner=Object.fromEntries(Object.entries(reports).map(([i,v])=>[i,new Proxy(v,{get(t,k){reads.push(i+":"+String(k));return t[k]},ownKeys(){throw Error("must not enumerate reports")}})]));
 const outer=new Proxy(inner,{get(t,k){reads.push(String(k));return t[k]},ownKeys(){throw Error("must not enumerate slots")}});
 const a=run(question,outer);
 assert.equal(a.status,"values-review",JSON.stringify(a));
 assert.equal(a.returnedRequestCount,5);
 assert.deepEqual(a.results.map(r=>r.index),[0,1,2,3]);
 assert.deepEqual(a.results[0].result.rows.map(r=>[r.id,r.value]),[["portfolio-value","31500"],["portfolio-profit","6300"]]);
 assert.equal(a.results[1].result.value,"6000.25");
 assert.equal(a.results[2].result.value,"3568500.00");
 assert.equal(a.results[3].result.value,"345.70");
 assert.deepEqual(reads,["0","0:portfolio","1","1:budget","2","2:portfolio","2:goal","3","3:position"]);
 assert.equal(a.executionAuthorized,false);
 assert.equal(a.sourceAuthenticityVerified,false);
});
test("all declarations are checked before any report access, even late clause failures",()=>{
 let reads=0;
 const untouched=new Proxy({}, {get(){reads++;throw Error("report read")},getOwnPropertyDescriptor(){reads++;throw Error("report inspected")}});
 for(const c of [{...declarations,3:{question:clauses[3],ticker:"IREN"}},{...declarations,2:{question:clauses[2]}},{...declarations,1:undefined},{...declarations,0:{question:clauses[1],scope:"portfolio"}},{...declarations,0:{question:clauses[0],scope:"budget"}},Object.create(declarations)]){
  const a=run(question,untouched,c);
  assert.equal(a.status,"blocked",JSON.stringify(a));
  assert.equal(a.reason,"batch-confirmations-unresolved");
  assert.deepEqual(a.results,[]);
  assert.equal(a.returnedRequestCount,0);
 }
 assert.equal(reads,0);
});
test("different position identities and dates require separate evidence slots",()=>{
 const q=["Výdaje za listopad 2026?","Hodnota pozice VWCE na jeden kus?","Hodnota pozice IREN na jeden kus?"];
 const iren=buildPositionAnalysis("IREN",{assetCount:1,holdingCount:1,quantityCount:1,quantity:8,valueCount:1,valueCzk:1234.56,pnlCount:1,pnlCzk:-20});
 const c={0:{question:q[0],scope:"budget"},1:{question:q[1],ticker:"VWCE"},2:{question:q[2],ticker:"IREN"}};
 const r={0:{budget:fixtures.get("B08")},1:{position:fixtures.get("S01")},2:{position:iren}};
 const a=run(q.join(" "),r,c);
 assert.equal(a.status,"values-review",JSON.stringify(a));
 assert.equal(a.results[0].result.rows[0].value,"6000.25");
 assert.equal(a.results[1].result.value,"345.70");
 assert.equal(a.results[2].result.value,"154.32");
 const bad=run(q.join(" "),{...r,2:r[1]},c);
 assert.equal(bad.status,"blocked");
 assert.equal(bad.reason,"batch-evidence-unresolved");
 assert.deepEqual(bad.results,[]);
});
test("missing, inherited, malformed, partial or mismatched evidence suppresses all values",()=>{
 for(const r of [{...reports,3:undefined},{...reports,3:Object.create(reports[3])},{...reports,3:{position:()=>{}}},{...reports,0:{portfolio:fixtures.get("P09")}},{...reports,1:{budget:fixtures.get("B08")}},{...reports,2:{portfolio:fixtures.get("P01"),goal:fixtures.get("B01")}}]){
  const a=run(question,r);
  assert.equal(a.status,"blocked",JSON.stringify(a));
  assert.ok(a.failures.length);
  assert.deepEqual(a.results,[]);
  assert.equal(a.returnedRequestCount,0);
 }
});
test("unreviewable batches do not inspect declarations or reports",()=>{
 for(const q of ["Výdaje? Nesrozumitelný dotaz?","Výdaje? Prodej VWCE?","Výdaje?"]){
  const a=run(q,poison,poison);
  assert.ok(["clarify","unsupported"].includes(a.status));
  assert.deepEqual(a.results,[]);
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
