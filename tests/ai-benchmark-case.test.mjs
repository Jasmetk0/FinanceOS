import test from "node:test";
import assert from "node:assert/strict";
import {parseBenchmarkRequest,runBenchmarkCase,benchmarkManifest,BenchmarkModelChanged} from "../lib/server/ai-benchmark-case.ts";
import {tryAcquireInference} from "../lib/server/ai-inference-lock.ts";
const raw={model:"local:1",digest:"a".repeat(64),variant:"evidence-first",caseId:"risk-concentration",confirmed:true};
test("benchmark accepts only a fixed case, supported variant, model identity and explicit confirmation",()=>{
 assert.ok(parseBenchmarkRequest(raw));
 for(const patch of [{confirmed:false},{model:"remote:1"},{digest:"bad"},{caseId:"unknown"},{variant:"arbitrary"},{prompt:"PRIVATE_INPUT"}])assert.equal(parseBenchmarkRequest({...raw,...patch}),null);
 assert.equal(benchmarkManifest().cases.length,24);
});
test("case runner checks exact inventory before sending only fixed synthetic evidence",async()=>{
 const input=parseBenchmarkRequest(raw),calls=[];
 const response=await runBenchmarkCase(input,async(url,init)=>{
   calls.push(url);
   if(url.endsWith("/api/tags"))return Response.json({models:[{name:raw.model,digest:raw.digest,size:1}]});
   const body=JSON.parse(init.body);assert.equal(body.messages.length,2);assert.ok(body.messages[1].content.startsWith(JSON.stringify(input.c.handoff,null,2)));
   return Response.json({model:raw.model,done:true,done_reason:"stop",message:{role:"assistant",content:JSON.stringify({summary:"40 %",evidenceIds:input.c.handoff.evidence.map(e=>e.id)})}});
 });
 assert.equal(calls.length,2);assert.equal(response.result.transport,"valid");assert.equal(response.result.markers[0].present,true);
 assert.equal(response.fingerprint,benchmarkManifest().fingerprint);
 let count=0;await assert.rejects(runBenchmarkCase(input,async()=>{count++;return Response.json({models:[]});}),BenchmarkModelChanged);assert.equal(count,1);
});
test("shared process lock prevents concurrent inference and stale releases",()=>{
 const a=tryAcquireInference();assert.ok(a);assert.equal(tryAcquireInference(),null);a();
 const b=tryAcquireInference();assert.ok(b);a();assert.equal(tryAcquireInference(),null);b();
 const c=tryAcquireInference();assert.ok(c);c();
});
