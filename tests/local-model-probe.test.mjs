import test from "node:test";
import assert from "node:assert/strict";
import {parseLocalModelName,probeLocalModel,PROBE_PROMPT} from "../lib/server/local-model-probe.ts";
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
