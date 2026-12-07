import test from "node:test";
import assert from "node:assert/strict";
import {createFinancialAnswerSession} from "../lib/shared/ai-financial-conversation-answer.ts";
import {conversationBenchmarkCases,REFERENCE_DATE as date} from "../scripts/build-ai-conversation-benchmark.mjs";
import {runConversationBenchmark} from "../scripts/benchmark-ai-conversation.mjs";
import {structuredBenchmarkCases} from "../scripts/build-ai-structured-benchmark.mjs";
import {runUnifiedChallenge} from "../scripts/benchmark-ai-unified-challenge.mjs";
const report=structuredBenchmarkCases().find(c=>c.id==="P01").report;
test("all seven synthetic conversations and 25 turns satisfy the complete evaluation contract",()=>{
 const r=runConversationBenchmark();
 assert.deepEqual(r.total,{conversations:7,conversationsPassed:7,turns:25,passed:25,critical:0},JSON.stringify(r.observations.filter(o=>!o.passed)));
 assert.equal(r.syntheticOnly,true);
 assert.equal(r.trainingEligible,false);
 assert.equal(r.deployable,false);
 assert.deepEqual(runConversationBenchmark(),r);
 assert.equal(conversationBenchmarkCases().length,7);
});
test("rendering consumes one report read and never repeats the calculation",()=>{
 const s=createFinancialAnswerSession(),q="Hodnota portfolia?";
 let reads=0;
 const reports={get portfolio(){reads++;if(reads>1)throw Error("Duplicate report access");return report;}};
 const t=s.submit(q,date,s.plan(q,date).revision,{mode:"single",reports,confirmations:{scope:"portfolio"}});
 assert.equal(reads,1);
 assert.equal(t.answer.status,"values-review");
 assert.equal(t.answer.sections[0].rows[0].display,"31 500 Kč");
 assert.equal(t.state.anchor.previousQuestion,q);
 assert.equal(t.state.financialValuesStored,false);
 assert.equal(t.state.confirmationsStored,false);
 assert.equal(t.executionAuthorized,false);
 assert.equal(Object.hasOwn(t,"preview"),false);
 t.answer.sections[0].rows[0].value="99999";
 t.state.anchor.previousQuestion="Výdaje?";
 assert.equal(s.snapshot().anchor.previousQuestion,q);
});
test("revision conflicts and reset do not publish stale answers or inspect reports",()=>{
 const s=createFinancialAnswerSession(),q="Hodnota portfolia?",p=s.plan(q,date);
 s.reset();
 const poison=new Proxy({}, {get(){throw Error("unexpected access")},getOwnPropertyDescriptor(){throw Error("unexpected inspection")}});
 const t=s.submit(q,date,p.revision,poison);
 assert.equal(t.status,"blocked");
 assert.equal(t.reason,"session-revision-conflict");
 assert.equal(t.answer,null);
 assert.equal(t.state.anchor,null);
});
test("sessions remain independent and failed report access clears context",()=>{
 const a=createFinancialAnswerSession(),b=createFinancialAnswerSession(),q="Hodnota portfolia?";
 a.submit(q,date,0,{mode:"single",reports:{portfolio:report},confirmations:{scope:"portfolio"}});
 assert.equal(b.plan("A čisté vklady?",date).proposal.status,"clarify");
 assert.throws(()=>a.submit(q,date,1,{mode:"single",reports:{get portfolio(){throw Error("report unavailable");}},confirmations:{scope:"portfolio"}}),/report unavailable/);
 assert.equal(a.snapshot().anchor,null);
 assert.equal(a.snapshot().revision,2);
});
test("all 253 frozen cases remain strict regressions",()=>{
 const r=runUnifiedChallenge();
 assert.equal(r.fixtureSha256,"71555f9723e89543945f4ac7825f16e30ffd780b34da30598d00694292ddd3b0");
 for(const [suite,count] of [["original",68],["challenge",40],["stress",48],["unified",57]]){
  assert.equal(r.prior[suite].passed,count);assert.equal(r.prior[suite].critical,0);
 }
 assert.equal(r.total.passed,40);assert.equal(r.total.critical,0);
});
