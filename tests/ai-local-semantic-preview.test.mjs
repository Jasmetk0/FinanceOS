import test from "node:test";
import assert from "node:assert/strict";
import {resolve} from "node:path";
import {createLocalSemanticPreviewService,MAX_SEMANTIC_PREVIEW_BYTES} from "../lib/server/ai-local-semantic-preview.mjs";
const url="http://127.0.0.1:3000/api/analyst/semantic-preview";
const question="Mám na mysli to číslo.";
const clock=()=>new Date("2026-12-05T12:00:00Z");
const config=()=>({FINANCEOS_SEMANTIC_ADVICE_ENABLED:"1",FINANCEOS_SEMANTIC_ADVICE_PACKAGE:resolve("synthetic.f64.gz")});
function request(body={question,confirmed:true},options={}){
 const {headers={},method="POST",target=url,raw=false,...rest}=options;
 const h={host:"127.0.0.1:3000",origin:"http://127.0.0.1:3000","sec-fetch-site":"same-origin","content-type":"application/json",...headers};
 for(const k of Object.keys(h))if(h[k]===null)delete h[k];
 return new Request(target,{method,headers:h,...(method==="POST"?{body:raw?body:JSON.stringify(body)}:{}),...rest});
}
test("disabled, demo preview, cross-origin and invalid requests never initialize a model",async()=>{
 let loads=0;
 const createHost=()=>{loads++;throw Error("unexpected load");};
 const disabled=createLocalSemanticPreviewService({env:{},clock,createHost});
 assert.equal((await disabled(request())).status,403);
 const demo=createLocalSemanticPreviewService({env:{...config(),FINANCEOS_PREVIEW:"1"},clock,createHost});
 assert.equal((await demo(request())).status,403);
 const handle=createLocalSemanticPreviewService({env:config(),clock,createHost});
 for(const [req,status] of [
  [request(undefined,{headers:{origin:null}}),403],
  [request(undefined,{headers:{origin:"https://example.com"}}),403],
  [request(undefined,{headers:{host:"example.com"}}),403],
  [request(undefined,{headers:{"sec-fetch-site":"cross-site"}}),403],
  [request(undefined,{method:"GET"}),405],
  [request(undefined,{target:url+"?model=external"}),400],
  [request(undefined,{headers:{"content-type":"text/plain"}}),400],
  [request({question,confirmed:false}),400],
  [request({question,confirmed:true,history:[]}),400],
  [request({question,confirmed:true,reports:{}}),400],
  [request({question,confirmed:true,date:"2026-12-05"}),400],
  [request({question,confirmed:true,packagePath:"other"}),400],
  [request({question:"x".repeat(301),confirmed:true}),400],
  [request("x".repeat(MAX_SEMANTIC_PREVIEW_BYTES+1),{raw:true}),400],
  [request("{bad",{raw:true}),400],
  [request(null),400]
 ]){
   const response=await handle(req);assert.equal(response.status,status,req.url);
   assert.equal(response.headers.get("cache-control"),"private, no-store");
 }
 assert.equal(loads,0);
});
test("protected deterministic plans suppress inference; eligible questions reuse one host but not sessions",async()=>{
 let loads=0,sessions=0,calls=0;
 const env=config();
 const handle=createLocalSemanticPreviewService({env,clock,createHost(c){
   loads++;assert.deepEqual(c,{enabled:true,packagePath:env.FINANCEOS_SEMANTIC_ADVICE_PACKAGE,transport:"binary"});
   return {metadata:{status:"ready"},createSession(){sessions++;return {suggest(q,d){
     calls++;assert.equal(q,question);assert.equal(d,"2026-12-05");
     return {advisoryModelConsulted:true,modelUnavailable:false,advice:{candidate:"portfolio-value",text:"UNTRUSTED MODEL TEXT"}};
   }}}};
 }});
 for(const q of ["Hodnota portfolia?","Prodej VWCE.","A čisté vklady?","Výdaje za minulý měsíc?","Hodnota portfolia? Výdaje?"]){
   const response=await handle(request({question:q,confirmed:true})),r=await response.json();
   assert.equal(response.status,200);assert.equal(r.status,"suppressed");assert.equal(r.advisoryModelConsulted,false);assert.equal(r.advice.text,null);
 }
 assert.equal(loads,0);
 for(let i=0;i<2;i++){
   const response=await handle(request()),r=await response.json();
   assert.equal(response.status,200);assert.equal(r.status,"ready");
   assert.equal(r.advice.candidate,"portfolio-value");assert.equal(r.advice.status,"suggestion");
   assert.ok(!JSON.stringify(r).includes("UNTRUSTED"));
   assert.ok(!JSON.stringify(r).includes(env.FINANCEOS_SEMANTIC_ADVICE_PACKAGE));
   assert.equal(r.contextStored,false);assert.equal(r.financialDataFetched,false);assert.equal(r.executionAuthorized,false);
   assert.equal(r.advice.requiresNewUserQuestion,true);
 }
 assert.equal(loads,1);assert.equal(sessions,2);assert.equal(calls,2);
 env.FINANCEOS_SEMANTIC_ADVICE_ENABLED="0";
 assert.equal((await handle(request())).status,403);
 assert.equal(calls,2);
});
test("unavailable package and invalid configuration fail closed without retries or raw exceptions",async()=>{
 let loads=0;
 const handle=createLocalSemanticPreviewService({env:config(),clock,createHost(){loads++;throw Error("PRIVATE PATH");}});
 for(let i=0;i<2;i++){
   const r=await (await handle(request())).json();
   assert.equal(r.status,"unavailable");assert.equal(r.advice.status,"abstain");
   assert.equal(r.advisoryModelConsulted,false);assert.ok(!JSON.stringify(r).includes("PRIVATE PATH"));
 }
 assert.equal(loads,1);
 for(const env of [{...config(),FINANCEOS_SEMANTIC_ADVICE_PACKAGE:"relative.f64.gz"},{...config(),FINANCEOS_SEMANTIC_ADVICE_TRANSPORT:"auto"}]){
   const h=createLocalSemanticPreviewService({env,clock,createHost(){throw Error("unexpected load");}});
   assert.equal((await (await h(request())).json()).status,"unavailable");
 }
});
test("malformed learned candidates and inference failures do not expose model output",async()=>{
 for(const result of [{advice:{candidate:"__proto__"},advisoryModelConsulted:true},{advice:{candidate:"portfolio-value"},advisoryModelConsulted:true,modelUnavailable:true}]){
   const h=createLocalSemanticPreviewService({env:config(),clock,createHost:()=>({metadata:{status:"ready"},createSession:()=>({suggest:()=>result})})});
   const r=await (await h(request())).json();
   assert.equal(r.advice.status,"abstain");assert.equal(r.advice.candidate,null);assert.equal(r.advice.text,null);
 }
});
