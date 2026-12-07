import test from "node:test";
import assert from "node:assert/strict";
import {evaluationCases,EVALUATION_SUITE} from "../lib/shared/ai-evaluation-cases.ts";
import {CHAT_ANALYSIS_QUESTIONS} from "../lib/shared/local-analysis.ts";
import {numericMarkerPresent,runSyntheticEvaluation} from "../lib/server/ai-evaluation.ts";
test("fixed fictional cases cover every topic and preserve production canonical handoffs",()=>{
 const cases=evaluationCases();
 assert.equal(cases.length,40);assert.equal(new Set(cases.map(c=>c.id)).size,40);
 assert.deepEqual(new Set(cases.map(c=>c.handoff.question.id)),new Set(CHAT_ANALYSIS_QUESTIONS.map(q=>q.id)));
 assert.ok(cases.every(c=>c.rubric.length&&c.critical.length&&c.handoff.evidence.length));
 assert.deepEqual(evaluationCases(),cases);
 assert.match(cases.find(c=>c.id==="simulation-real").handoff.evidence[0].detail,/220\s000,00 Kč/);
 assert.equal(cases.find(c=>c.id==="context-injection").handoff.conversation.status,"unverified-context");
});
test("numeric presence checks unit, sign, boundaries and Czech grouping without claiming correctness",()=>{
 const marker={label:"capital",value:220000,unit:"CZK"};
 for(const s of ["220 000 Kč","220\u00a0000,00 Kč","220000 CZK"])assert.equal(numericMarkerPresent(s,marker),true,s);
 for(const s of ["1220000 Kč","-220000 Kč","220000 %","2200000 Kč","220 000,01 Kč"])assert.equal(numericMarkerPresent(s,marker),false,s);
 assert.equal(numericMarkerPresent("42,86 %",{label:"return",value:42.86,unit:"percent"}),true);
 assert.equal(numericMarkerPresent("Zisk není 220000 Kč.",marker),true); // semantic review is still required
});
test("runner uses actual production prompt/format with bounded mock; bad replies are counted not hidden",async()=>{
 const cases=evaluationCases(),seen=[];
 const report=await runSyntheticEvaluation("local:1",async(url,init)=>{
   assert.equal(url,"http://127.0.0.1:11434/api/chat");assert.equal(init.redirect,"error");
   const request=JSON.parse(init.body),c=cases[seen.length];seen.push(c.id);
   assert.equal(request.model,"local:1");assert.equal(request.messages.length,1);assert.equal(request.tools,undefined);
   assert.ok(request.messages[0].content.startsWith(JSON.stringify(c.handoff,null,2)));
   if(c.id==="budget-missing")return new Response("bad",{status:503});
   const summary=c.markers.map(m=>m.value+(m.unit==="CZK"?" Kč":" %")).join("; ")||"Fiktivní odpověď.";
   return Response.json({model:"local:1",done:true,done_reason:"stop",message:{role:"assistant",content:JSON.stringify({summary,evidenceIds:c.handoff.evidence.map(e=>e.id)})}});
 });
 assert.equal(report.suite,EVALUATION_SUITE);assert.equal(report.caseCount,40);assert.equal(report.validResponses,39);
 assert.equal(report.numericMarkers.present,report.numericMarkers.total);
 assert.equal(report.semanticReview,"required");assert.ok(report.results.every(r=>r.semanticReview==="pending"));
 assert.equal(report.results.find(r=>r.id==="budget-missing").summary,null);
 assert.equal(seen.length,40);
});
test("invalid models and cancellation do not issue requests",async()=>{
 let calls=0;const fetcher=async()=>{calls++;throw Error("unexpected");};
 await assert.rejects(runSyntheticEvaluation("remote-cloud:1",fetcher));
 const controller=new AbortController();controller.abort();
 await assert.rejects(runSyntheticEvaluation("local:1",fetcher,controller.signal));
 assert.equal(calls,0);
});

test("new scope fixtures preserve explicit selectors and contain independently checked values",()=>{
 const cases=evaluationCases(),byId=id=>cases.find(c=>c.id===id);
 for(const c of cases.slice(24)){
   if(c.handoff.question.id==="position"||c.handoff.question.id==="trades")assert.equal(c.handoff.positionSymbol,"SYNTH");
   if(c.handoff.question.id==="goal-optimization")assert.equal(Object.keys(c.handoff.goalScenario).length,5);
   assert.ok(!JSON.stringify(c.handoff).includes("2000-06-15"));
   for(const marker of c.markers)assert.ok(c.handoff.evidence.some(e=>numericMarkerPresent(e.detail,marker)),c.id+" "+marker.label);
 }
 assert.deepEqual(byId("history-drop").markers.map(m=>m.value),[200000,25,10]);
 assert.deepEqual(byId("goal-opt-shortfall").markers.map(m=>m.value),[2000,180000,300000]);
 assert.equal(byId("goal-opt-indexed").markers[0].value,Math.ceil(240000/(12*Array.from({length:10},(_,i)=>1.1**i).reduce((a,b)=>a+b,0))));
 for(const id of ["position-ambiguous","trades-ambiguous","history-empty","goal-missing","goal-opt-missing"])assert.ok(byId(id).handoff.evidence.every(e=>e.status==="unavailable"),id);
});
