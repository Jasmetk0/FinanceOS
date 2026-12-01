import assert from "node:assert/strict";
import {createServer} from "node:http";
const model="financeos-test:1";
const prompt="Fiktivní příklad: cílová částka je 100 Kč, naspořeno je 40 Kč. Kolik chybí? Odpověz jednou krátkou větou česky.";
const expected={model,stream:false,think:false,keep_alive:0,messages:[{role:"user",content:prompt}],options:{temperature:0,num_predict:128,num_ctx:2048}};

/** Own the fixed loopback port before enabling the model. Never send a
 * request to an existing Ollama process; a port collision fails the test. */
export async function checkModelProbe(start,dir){
 assert.ok(dir&&/financeos-bench-model-/.test(dir),"Isolated benchmark profile required");
 let mode="ok",calls=[],redirects=0,app,fixtureError;
 const fixture=createServer(async(req,res)=>{
   try{
     if(req.url==="/redirect-target"){redirects++;res.writeHead(500).end();return;}
     assert.equal(req.method,"POST");assert.equal(req.url,"/api/chat");
     const chunks=[];let bytes=0;
     for await(const chunk of req){bytes+=chunk.length;assert.ok(bytes<=4096);chunks.push(chunk);}
     const body=JSON.parse(Buffer.concat(chunks).toString("utf8"));
     calls.push(body);
     if(mode==="structured"||mode==="invalid-source"){
       assert.equal(body.model,model);assert.equal(body.stream,false);assert.equal(body.tools,undefined);
       assert.match(body.messages[0].content,/Fiktivní portfolio/);assert.match(body.messages[0].content,/40 %/);
       assert.deepEqual(body.format.properties.evidenceIds.items.enum,["concentration","coverage"]);
       const answer={summary:"Fiktivní koncentrace a neúplná evidence.",evidenceIds:["concentration",mode==="structured"?"coverage":"unknown"]};
       res.writeHead(200,{"Content-Type":"application/json"}).end(JSON.stringify({model,done:true,done_reason:"stop",message:{role:"assistant",content:JSON.stringify(answer)}}));return;
     }
     assert.deepEqual(body,expected);
     if(mode==="error"){res.writeHead(500).end("PRIVATE_UPSTREAM_ERROR");return;}
     if(mode==="redirect"){res.writeHead(302,{Location:"http://127.0.0.1:11434/redirect-target"}).end();return;}
     const payload={model,done:true,done_reason:mode==="partial"?"length":"stop",message:{role:"assistant",content:"Chybí 60 Kč."}};
     res.writeHead(200,{"Content-Type":"application/json"});
     res.end(JSON.stringify(payload));
   }catch(error){fixtureError=error;if(!res.headersSent)res.writeHead(500);res.end();}
 });
 await new Promise((resolve,reject)=>{
   fixture.once("error",reject);
   fixture.listen(11434,"127.0.0.1",()=>{fixture.off("error",reject);resolve();});
 });
 const post=async(base,options={},suffix="")=>{
   const response=await fetch(base+"/api/analyst/model-probe"+suffix,{method:"POST",cache:"no-store",signal:AbortSignal.timeout(20000),...options});
   assert.match(response.headers.get("cache-control")??"",/no-store/);
   assert.equal(response.headers.get("x-content-type-options"),"nosniff");
   const body=await response.json();
   if(fixtureError)throw fixtureError;
   return {status:response.status,body};
 };
 try{
   app=await start(dir,null,{FINANCEOS_LOCAL_MODEL_ENABLED:"0",FINANCEOS_LOCAL_MODEL:model});
   assert.equal((await post(app.base)).status,503);
   assert.equal(calls.length,0);
   await app.stop();app=undefined;
   app=await start(dir,null,{FINANCEOS_LOCAL_MODEL_ENABLED:"1",FINANCEOS_LOCAL_MODEL:model});
   assert.equal((await post(app.base,{headers:{Origin:"https://example.invalid","Sec-Fetch-Site":"cross-site"}})).status,403);
   assert.equal(calls.length,0);
   const good=await post(app.base,{headers:{"Content-Type":"application/json"},body:JSON.stringify({prompt:"PRIVATE_INPUT_MUST_NOT_BE_FORWARDED"})});
   assert.deepEqual(good,{status:200,body:{schema:"financeos-local-model-probe-v1",model,answer:"Chybí 60 Kč."}});
   assert.equal(calls.length,1);
   for(const failure of ["error","partial","redirect"]){
     mode=failure;
     const result=await post(app.base);
     assert.equal(result.status,502);
     assert.deepEqual(Object.keys(result.body),["error"]);
     assert.ok(!JSON.stringify(result.body).includes("PRIVATE_UPSTREAM_ERROR"));
   }
   assert.equal(redirects,0);
   mode="ok";
   assert.deepEqual(await post(app.base),good);
   assert.equal(calls.length,5);
   assert.equal((await post(app.base,{},"?scenario=unknown")).status,400);
   assert.equal(calls.length,5);
   mode="structured";
   const structured=await post(app.base,{},"?scenario=portfolio");
   assert.equal(structured.status,200);assert.equal(structured.body.schema,"financeos-synthetic-model-analysis-v1");
   assert.deepEqual(structured.body.evidenceIds,["concentration","coverage"]);
   assert.deepEqual(structured.body.evidence.map(e=>e.id),["concentration","coverage"]);
   mode="invalid-source";assert.equal((await post(app.base,{},"?scenario=portfolio")).status,502);
   assert.equal(calls.length,7);
   assert.ok(calls.every(body=>!JSON.stringify(body).includes("PRIVATE_INPUT")));
   return {disabledByDefault:true,crossOriginRejected:true,syntheticOnly:true,upstreamErrorRedacted:true,partialRejected:true,redirectBlocked:true,recovered:true,structuredResponse:true,invalidEvidenceRejected:true,fixtureRequests:calls.length};
 }finally{
   try{if(app)await app.stop();}
   finally{fixture.closeAllConnections();await new Promise((resolve,reject)=>fixture.close(e=>e?reject(e):resolve()));}
 }
}
