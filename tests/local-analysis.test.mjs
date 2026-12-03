import test from "node:test";
import assert from "node:assert/strict";
import {MAX_LOCAL_QUESTION_LENGTH,validLocalQuestion,parseApprovedModelResponse,parseLocalAnalysis,analyzeLocalEvidence,formatLocalAnalysis,answerLocalAnalysisQuestion,LOCAL_ANALYSIS_QUESTIONS,buildLocalQuestionHandoff} from "../lib/shared/local-analysis.ts";
const empty={holdingValuesCzk:[],accountCount:0,staleAccountCount:0,unreconciledAccountCount:0,unclassifiedFlowCount:0,performanceAccountCount:0,performanceStaleCount:0,recentMonths:[]};
test("local analysis distinguishes absent evidence from zero results",()=>{
 const report=analyzeLocalEvidence(empty);
 assert.equal(report.schema,"financeos-local-analysis-v1");
 assert.equal(report.findings.length,5);
 assert.ok(report.findings.every(f=>f.status==="unavailable"));
});
test("local analysis reports positive-position concentration and evidence warnings",()=>{
 const input={...empty,holdingValuesCzk:[50,30,20,-10,0],accountCount:3,staleAccountCount:1,
 unreconciledAccountCount:2,performanceAccountCount:2,performanceStaleCount:1,unclassifiedFlowCount:4,
 recentMonths:[{incomeCzk:100,giftsCzk:0,interestCzk:0,cashbackCzk:0,netCzk:25}]};
 const before=JSON.stringify(input);
 const report=analyzeLocalEvidence(input);
 const byId=Object.fromEntries(report.findings.map(f=>[f.id,f]));
 assert.equal(byId.concentration.status,"attention");assert.match(byId.concentration.detail,/50.*100/);
 assert.equal(byId.freshness.status,"attention");assert.match(byId.freshness.detail,/1 z 3/);
 assert.equal(byId.reconciliation.status,"attention");assert.equal(byId.performance.status,"attention");
 assert.equal(byId.cashflow.status,"observed");assert.match(byId.cashflow.detail,/25/);
 assert.equal(JSON.stringify(input),before);
});
test("no fabricated savings rate or concentration for invalid denominator",()=>{
 const report=analyzeLocalEvidence({...empty,holdingValuesCzk:[1,NaN],recentMonths:[{incomeCzk:0,giftsCzk:0,interestCzk:0,cashbackCzk:0,netCzk:-20}]});
 assert.equal(report.findings.find(f=>f.id==="concentration").status,"unavailable");
 assert.equal(report.findings.find(f=>f.id==="cashflow").status,"unavailable");
});

test("plain text report preserves calculated findings and discloses its scope",()=>{
 const report=analyzeLocalEvidence(empty);
 const text=formatLocalAnalysis(report,"2026-12-01T10:00:00Z");
 assert.ok(text.includes("2026-12-01T10:00:00.000Z"));
 for(const finding of report.findings){assert.ok(text.includes(finding.title));assert.ok(text.includes(finding.detail));}
 assert.match(text,/bez externího AI modelu/);
 assert.match(text,/osobní finanční informace/);
 assert.throws(()=>formatLocalAnalysis(report,"invalid"),RangeError);
});

test("fixed questions select exact existing evidence and do not invent missing findings",()=>{
 const report=analyzeLocalEvidence(empty);
 const before=JSON.stringify(report);
 for(const q of LOCAL_ANALYSIS_QUESTIONS){
   const answer=answerLocalAnalysisQuestion(report,q.id);
   assert.equal(answer.status,"unavailable");
   assert.deepEqual(answer.evidence.map(e=>e.id),q.findings);
   for(const e of answer.evidence){
     assert.equal(e.detail,report.findings.find(f=>f.id===e.id).detail);
     assert.ok(e.nextStep&&e.href.startsWith("/"));
   }
 }
 assert.equal(answerLocalAnalysisQuestion(report,"arbitrary question"),null);
 assert.equal(answerLocalAnalysisQuestion({...report,findings:[]},"risk"),null);
 assert.equal(JSON.stringify(report),before);
});
test("question status prioritizes recorded warnings and retains unavailable evidence",()=>{
 const report=analyzeLocalEvidence({...empty,holdingValuesCzk:[50,20]});
 const risk=answerLocalAnalysisQuestion(report,"risk");
 assert.equal(risk.status,"attention");
 assert.deepEqual(risk.evidence.map(e=>e.status),["attention","unavailable"]);
 const observed=analyzeLocalEvidence({...empty,recentMonths:[{incomeCzk:100,giftsCzk:0,interestCzk:0,cashbackCzk:0,netCzk:10}]});
 const savings=answerLocalAnalysisQuestion(observed,"savings");
 assert.equal(savings.status,"observed");
 assert.equal(savings.evidence[0].nextStep,null);
});

test("question handoff contains only selected evidence and explicit limitations",()=>{
 const report=analyzeLocalEvidence({...empty,holdingValuesCzk:[50,20]});
 const before=JSON.stringify(report);
 const result=buildLocalQuestionHandoff(report,"risk","2026-12-01T10:00:00Z");
 assert.equal(result.schema,"financeos-analyst-question-v1");
 assert.equal(result.receivedAt,"2026-12-01T10:00:00.000Z");
 assert.deepEqual(result.evidence,report.findings.filter(f=>["concentration","freshness"].includes(f.id)));
 assert.ok(result.limitations.some(s=>s.includes("Není anonymizovaný")));
 assert.ok(!JSON.stringify(result).includes("cashflow"));
 assert.ok(!JSON.stringify(result).includes("/investments"));
 assert.equal(JSON.stringify(report),before);
 assert.equal(buildLocalQuestionHandoff(report,"unknown","2026-12-01T10:00:00Z"),null);
 assert.equal(buildLocalQuestionHandoff(report,"risk","invalid"),null);
});

test("report parser accepts only canonical complete v1 finding structure",()=>{
 const report=analyzeLocalEvidence(empty);
 const parsed=parseLocalAnalysis(report);
 assert.deepEqual(parsed,report);assert.notEqual(parsed,report);assert.notEqual(parsed.findings[0],report.findings[0]);
 const invalid=[
   null,[],{...report,extra:"unexpected"},{...report,schema:"other"},
   {...report,findings:report.findings.slice(0,4)},
   {...report,findings:[report.findings[0],...report.findings.slice(0,4)]},
   {...report,findings:[...report.findings].reverse()},
   ...[{id:"unknown"},{title:"PRIVATE"},{status:"safe"},{detail:" "},{detail:"x".repeat(2049)},{detail:"line\nline"},{raw_json:"PRIVATE"}].map(patch=>({...report,findings:[{...report.findings[0],...patch},...report.findings.slice(1)]})),
 ];
 for(const raw of invalid)assert.throws(()=>parseLocalAnalysis(raw),RangeError);
 const bad={...report,findings:[{...report.findings[0],status:"safe"},...report.findings.slice(1)]};
 assert.equal(answerLocalAnalysisQuestion(bad,"risk"),null);
 assert.equal(buildLocalQuestionHandoff(bad,"risk","2026-12-01T10:00:00Z"),null);
 assert.throws(()=>formatLocalAnalysis(bad,"2026-12-01T10:00:00Z"),RangeError);
});

test("approved model response is checked against the exact selected evidence",()=>{
 const valid={schema:"financeos-approved-model-analysis-v1",model:"local:1",summary:"Model interpretation",evidenceIds:["freshness","concentration"]};
 const ids=["concentration","freshness"];
 assert.deepEqual(parseApprovedModelResponse(valid,"local:1",ids),{summary:valid.summary,evidenceIds:valid.evidenceIds});
 for(const patch of [{extra:"x"},{model:"other"},{schema:"unknown"},{summary:" "},{summary:"x".repeat(1201)},{evidenceIds:["concentration","concentration"]},{evidenceIds:["concentration","unknown"]},{evidenceIds:["concentration"]}]){
   assert.throws(()=>parseApprovedModelResponse({...valid,...patch},"local:1",ids),RangeError);
 }
});

test("selected scope uses only the requested available summaries",()=>{
 const recentMonths=Array.from({length:12},(_,i)=>({incomeCzk:100,giftsCzk:0,interestCzk:0,cashbackCzk:0,netCzk:i<6?10:i<9?20:50}));
 const input={...empty,recentMonths};
 const reports=[3,6,12].map(n=>analyzeLocalEvidence(input,n));
 for(const r of reports)assert.deepEqual(r.findings.slice(0,4),reports[0].findings.slice(0,4));
 assert.match(reports[0].findings[4].detail,/50 %/);
 assert.match(reports[1].findings[4].detail,/35 %/);
 assert.match(reports[2].findings[4].detail,/22,5 %/);
 assert.match(analyzeLocalEvidence({...empty,recentMonths:recentMonths.slice(0,2)},12).findings[4].detail,/2 dostupných.*požadováno 12/);
 assert.throws(()=>analyzeLocalEvidence(input,4),RangeError);
});

test("custom question is optional, bounded and never expands the selected evidence",()=>{
 const report=analyzeLocalEvidence({...empty,holdingValuesCzk:[50,20]});
 const timestamp="2026-12-01T10:00:00Z";
 const original=buildLocalQuestionHandoff(report,"risk",timestamp);
 const question="Co znamená koncentrace pro moje portfolio?";
 const custom=buildLocalQuestionHandoff(report,"risk",timestamp,question);
 assert.equal(custom.customQuestion,question);
 assert.deepEqual(custom.evidence,original.evidence);
 assert.deepEqual(custom.question,original.question);
 assert.match(custom.instruction,/podklady nestačí/);
 assert.equal(Object.hasOwn(original,"customQuestion"),false);
 assert.ok(validLocalQuestion("a".repeat(MAX_LOCAL_QUESTION_LENGTH)));
 for(const bad of [""," "," x","x ","a".repeat(MAX_LOCAL_QUESTION_LENGTH+1),"x\ny","x\u202ey",null,42,{},[]]){
   assert.equal(validLocalQuestion(bad),false);
   assert.equal(buildLocalQuestionHandoff(report,"risk",timestamp,bad),null);
 }
});
