import test from "node:test";
import assert from "node:assert/strict";
import {parseLocalModelName,probeLocalModel,PROBE_PROMPT,probeSyntheticPortfolio,parseSyntheticModelAnswer,PORTFOLIO_PROMPT,SYNTHETIC_EVIDENCE,configuredApprovedModel,analyzeApprovedQuestion} from "../lib/server/local-model-probe.ts";
const model="llama3.2:3b";
const valid={model,done:true,done_reason:"stop",message:{role:"assistant",content:"Chybí 60 Kč."}};
const reply=(data=valid)=>new Response(JSON.stringify(data),{headers:{"Content-Type":"application/json"}});
test("local probe uses only fixed loopback URL and synthetic prompt",async()=>{
 const result=await probeLocalModel(model,async(url,options)=>{
   assert.equal(url,"http://127.0.0.1:11434/api/chat");assert.equal(options.redirect,"error");
   assert.equal(options.method,"POST");assert.ok(options.signal instanceof AbortSignal);
   const request=JSON.parse(options.body);
   assert.deepEqual(request.messages,[{role:"user",content:PROBE_PROMPT}]);
   assert.equal(request.model,model);assert.equal(request.stream,false);
   assert.equal(request.options.num_predict,128);assert.equal(request.keep_alive,0);
   assert.equal(request.tools,undefined);return reply();
 });
 assert.deepEqual(result,{schema:"financeos-local-model-probe-v1",model,answer:"Chybí 60 Kč."});
});
test("probe rejects cloud names, URL syntax, mismatched model and incomplete responses",async()=>{
 for(const bad of ["https://example.com","name:cloud","foo-cloud:latest","../model","a/b","a\nb","",undefined])assert.equal(parseLocalModelName(bad),null);
 assert.equal(parseLocalModelName(model),model);
 await assert.rejects(probeLocalModel("foo-cloud",()=>{throw Error("must not fetch");}),/Invalid local model name/);
 for(const patch of [{done:false},{done_reason:"length"},{model:"other"},{message:{role:"assistant",content:""}},{message:{role:"assistant",content:"OK",tool_calls:[{}]}}])
   await assert.rejects(probeLocalModel(model,async()=>reply({...valid,...patch})),/Invalid|invalid|Incomplete/);
 await assert.rejects(probeLocalModel(model,async()=>new Response("PRIVATE", {status:500})),/Local model request failed/);
});
test("probe bounds actual response stream even with false content length",async()=>{
 let canceled=false;
 const stream=new ReadableStream({pull(controller){controller.enqueue(new Uint8Array(32*1024));},cancel(){canceled=true;}});
 await assert.rejects(probeLocalModel(model,async()=>new Response(stream,{headers:{"Content-Length":"1"}})),/too large/);
 assert.equal(canceled,true);
});

test("synthetic portfolio requests structured output and verifies source identifiers",async()=>{
 const answer={summary:"Fiktivní pozice je koncentrovaná a evidence toků neúplná.",evidenceIds:["coverage","concentration"]};
 const result=await probeSyntheticPortfolio(model,async(url,options)=>{
   assert.equal(url,"http://127.0.0.1:11434/api/chat");
   const body=JSON.parse(options.body);
   assert.deepEqual(body.messages,[{role:"user",content:PORTFOLIO_PROMPT}]);
   assert.deepEqual(body.format.properties.evidenceIds.items.enum,["concentration","coverage"]);
   assert.equal(body.options.num_predict,512);assert.equal(body.tools,undefined);
   return reply({...valid,message:{role:"assistant",content:JSON.stringify(answer)}});
 });
 assert.deepEqual(result,{schema:"financeos-synthetic-model-analysis-v1",model,...answer,evidence:SYNTHETIC_EVIDENCE});
 for(const bad of [{...answer,evidenceIds:["coverage","coverage"]},{...answer,evidenceIds:["coverage","unknown"]},{...answer,evidenceIds:["coverage"]},{...answer,extra:"x"},{...answer,summary:" "}]){
   assert.throws(()=>parseSyntheticModelAnswer(JSON.stringify(bad)));
   await assert.rejects(probeSyntheticPortfolio(model,async()=>reply({...valid,message:{role:"assistant",content:JSON.stringify(bad)}})));
 }
 assert.throws(()=>parseSyntheticModelAnswer("not JSON"));
});

test("financial model opt-in is separate and denied in preview",()=>{
 const env={FINANCEOS_LOCAL_MODEL_ENABLED:"1",FINANCEOS_LOCAL_MODEL:model};
 assert.equal(configuredApprovedModel(env),null);
 assert.equal(configuredApprovedModel({...env,FINANCEOS_LOCAL_MODEL_FINANCIAL_DATA:"1"}),model);
 assert.equal(configuredApprovedModel({...env,FINANCEOS_LOCAL_MODEL_FINANCIAL_DATA:"1",FINANCEOS_PREVIEW:"1"}),null);
});
test("approved question model sends exact scoped handoff and validates references",async()=>{
 const handoff={question:{id:"savings",text:"Synthetic"},evidence:[{id:"cashflow",detail:"Synthetic evidence"}]};
 const result=await analyzeApprovedQuestion(model,handoff,async(url,options)=>{
   assert.equal(url,"http://127.0.0.1:11434/api/chat");
   const body=JSON.parse(options.body);
   assert.ok(body.messages[0].content.startsWith(JSON.stringify(handoff,null,2)+"\n"));
   assert.deepEqual(body.format.properties.evidenceIds.items.enum,["cashflow"]);
   return reply({...valid,message:{role:"assistant",content:JSON.stringify({summary:"Test",evidenceIds:["cashflow"]})}});
 });
 assert.equal(result.schema,"financeos-approved-model-analysis-v1");
 await assert.rejects(analyzeApprovedQuestion(model,handoff,async()=>reply({...valid,message:{role:"assistant",content:'{"summary":"Test","evidenceIds":["other"]}'}})));
});
