import assert from "node:assert/strict";
import {createServer} from "node:http";
import {join} from "node:path";
import {createRequire} from "node:module";
import {DatabaseSync} from "node:sqlite";
import {seedBenchmarkDatabase} from "./benchmark-fixture.mjs";
import {buildLocalQuestionHandoff} from "../lib/shared/local-analysis.ts";
const model="financeos-test:1";
const prompt="Fiktivní příklad: cílová částka je 100 Kč, naspořeno je 40 Kč. Kolik chybí? Odpověz jednou krátkou větou česky.";
const expected={model,stream:false,think:false,keep_alive:0,messages:[{role:"user",content:prompt}],options:{temperature:0,num_predict:128,num_ctx:2048}};

/** Own the fixed loopback port before enabling the model. Never send a
 * request to an existing Ollama process; a port collision fails the test. */
export async function checkModelProbe(start,dir,asOf,browserDir){
 assert.ok(dir&&/financeos-bench-model-/.test(dir),"Isolated benchmark profile required");
 let mode="ok",calls=[],redirects=0,app,fixtureError,approvedText;
 const fixture=createServer(async(req,res)=>{
   try{
     if(req.url==="/redirect-target"){redirects++;res.writeHead(500).end();return;}
     assert.equal(req.method,"POST");assert.equal(req.url,"/api/chat");
     const chunks=[];let bytes=0;
     for await(const chunk of req){bytes+=chunk.length;assert.ok(bytes<=32768);chunks.push(chunk);}
     const body=JSON.parse(Buffer.concat(chunks).toString("utf8"));
     calls.push(body);
     if(["approved","approved-bad","approved-number","approved-context"].includes(mode)){
       assert.equal(body.model,model);assert.equal(body.stream,false);assert.equal(body.tools,undefined);
       assert.equal(body.messages.length,1);assert.equal(body.messages[0].role,"user");
       const ids=["concentration","freshness"];
       const format={type:"object",additionalProperties:false,required:["summary","evidenceIds"],properties:{summary:{type:"string",minLength:1,maxLength:1200},evidenceIds:{type:"array",items:{type:"string",enum:ids},minItems:2,maxItems:2,uniqueItems:true}}};
       assert.deepEqual(body.format,format);
       assert.equal(body.messages[0].content,approvedText+"\nKaždou větu obsahující číslici doslova převezmi z detailu schváleného podkladu, včetně interpunkce a jednotky. Číselné věty nepřeformulovávej ani nepřepočítávej. Ostatní text je pouze vysvětlení podkladů. Vrať pouze JSON podle schématu: "+JSON.stringify(format));
       assert.equal(body.options.num_ctx,8192);
       for(const token of ["bench-account-","bench-asset-","bench-tx-","BENCH ACCOUNT","BENCH ASSET","PRIVATE_INPUT"])
         assert.ok(!JSON.stringify(body).includes(token));
       const concentration=JSON.parse(approvedText).evidence.find(e=>e.id==="concentration").detail;
       const literal=concentration.match(/[0-9]+(?:[,.][0-9]+)?[ \u00a0\u202f]*%/u)?.[0];
       assert.ok(literal);
       const summary=mode==="approved-number"?"Nedoložený výnos: 987654321 Kč.":mode==="approved-context"?"Výnos portfolia: "+literal+".":"Syntetický modelový výsledek.";
       const answer={summary,evidenceIds:["concentration",mode==="approved-bad"?"unknown":"freshness"]};
       res.writeHead(200,{"Content-Type":"application/json"}).end(JSON.stringify({model,done:true,done_reason:"stop",message:{role:"assistant",content:JSON.stringify(answer)}}));return;
     }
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
   assert.equal((await post(app.base,{},"?scenario=approved")).status,503);
   assert.equal(calls.length,7);
   // Initialize and seed only the isolated profile, with no model request.
   assert.ok((await fetch(app.base+"/",{cache:"no-store"})).ok);
   await app.stop();app=undefined;
   const file=join(dir,"financeos.sqlite");
   seedBenchmarkDatabase(file,{accounts:2,assets:8,transactions:40,days:30},asOf);
   const env={FINANCEOS_LOCAL_MODEL_ENABLED:"1",FINANCEOS_LOCAL_MODEL:model,FINANCEOS_LOCAL_MODEL_FINANCIAL_DATA:"1"};
   app=await start(dir,null,{...env,FINANCEOS_PREVIEW:"1"});
   assert.equal((await post(app.base,{},"?scenario=approved")).status,503);
   assert.equal(calls.length,7);
   await app.stop();app=undefined;
   app=await start(dir,null,{...env,FINANCEOS_PREVIEW:"0"});
   const readReport=async()=>{
     const r=await fetch(app.base+"/api/analyst/local",{cache:"no-store"});
     assert.equal(r.status,200);return r.json();
   };
   const report=await readReport();
   const handoff=buildLocalQuestionHandoff(report,"risk","2026-12-01T10:00:00Z");
   assert.ok(handoff);
   approvedText=JSON.stringify(handoff,null,2);
   const approval={model,confirmed:true,handoff:approvedText};
   const approve=(payload,headers={})=>post(app.base,{headers:{"Content-Type":"application/json",...headers},body:JSON.stringify(payload)},"?scenario=approved");
   const authorize=(payload,headers={})=>post(app.base,{headers:{"Content-Type":"application/json",...headers},body:JSON.stringify(payload)},"?scenario=authorize");
   const grant=async(payload)=>{const r=await authorize(payload);assert.equal(r.status,200);assert.match(r.body.token,/^[a-f0-9]{64}$/);return {...payload,token:r.body.token};};
   assert.equal((await approve(approval,{Origin:"https://example.invalid","Sec-Fetch-Site":"cross-site"})).status,403);
   assert.equal((await post(app.base,{body:"not json"},"?scenario=approved")).status,400);
   for(const patch of [{confirmed:false},{model:"other:1"},{handoff:approvedText+" "},{extra:"PRIVATE_INPUT"}])
     assert.equal((await authorize({...approval,...patch})).status,409);
   assert.equal(calls.length,7);
   mode="approved";
   assert.equal((await approve(approval)).status,409);
   const firstGrant=await grant(approval);
   const approved=await approve(firstGrant);
   assert.deepEqual(approved,{status:200,body:{schema:"financeos-approved-model-analysis-v1",model,summary:"Syntetický modelový výsledek.",evidenceIds:["concentration","freshness"]}});
   assert.equal(calls.length,8);
   assert.equal((await approve(firstGrant)).status,409);
   assert.equal(calls.length,8);
   mode="approved-bad";const failedGrant=await grant(approval);assert.equal((await approve(failedGrant)).status,502);
   assert.equal((await approve(failedGrant)).status,409);
   assert.equal(calls.length,9);
   // Change evidence in the temporary database. The old exact approval
   // must no longer authorize transmission of the newly calculated report.
   const staleGrant=await grant(approval);
   const db=new DatabaseSync(file);
   try{
     db.exec("PRAGMA busy_timeout=5000");
     const changed=db.prepare("UPDATE holdings SET market_value_czk=9000,market_value=9000 WHERE id='bench-holding-0'").run();
     assert.equal(changed.changes,1);
   }finally{db.close();}
   const next=buildLocalQuestionHandoff(await readReport(),"risk",handoff.receivedAt);
   assert.ok(next);assert.notEqual(JSON.stringify(next,null,2),approvedText);
   assert.equal((await approve(staleGrant)).status,409);
   assert.equal((await authorize(approval)).status,409);
   assert.equal(calls.length,9);
   approvedText=JSON.stringify(next,null,2);mode="approved";
   assert.equal((await approve(await grant({...approval,handoff:approvedText}))).status,200);
   assert.equal(calls.length,10);
   // A valid source ID list does not authorize novel or misattributed numbers.
   for(const failure of ["approved-number","approved-context"]){
     mode=failure;
     const payload=await grant({...approval,handoff:approvedText});
     const denied=await approve(payload);
     assert.equal(denied.status,422);
     assert.deepEqual(Object.keys(denied.body),["error"]);
     assert.ok(!JSON.stringify(denied.body).includes("987654321"));
     assert.equal((await approve(payload)).status,409);
   }
   assert.equal(calls.length,12);
   mode="approved";
   let approvedBrowser=false;
   if(browserDir){
     const {chromium}=createRequire(join(browserDir,"package.json"))("playwright");
     const browser=await chromium.launch({headless:true});
     try{
       const context=await browser.newContext({locale:"cs-CZ"});
       await context.route("**/*",route=>new URL(route.request().url()).origin===app.base?route.continue():route.abort());
       const page=await context.newPage();
       assert.ok((await page.goto(app.base+"/analyst",{waitUntil:"load",timeout:60000}))?.ok());
       const panel=page.locator("[data-local-analyst]");
       await panel.getByRole("button",{name:"Spustit lokální analýzu",exact:true}).click();
       await panel.getByRole("button",{name:"Jak koncentrované jsou moje evidované pozice?",exact:true}).click();
       const region=panel.getByRole("region",{name:"Podklad pro externího AI asistenta",exact:true});
       await region.getByRole("button",{name:"Zobrazit podklad otázky",exact:true}).click();
       const modelUi=region.locator("[data-approved-model-analysis]");
       const consent=modelUi.getByRole("checkbox");
       const submit=modelUi.getByRole("button",{name:"Analyzovat schválený podklad",exact:true});
       await submit.waitFor({state:"visible"});
       assert.equal(await submit.isDisabled(),true);
       await consent.check();
       assert.equal(await submit.isEnabled(),true);
       // Hiding the preview discards the separate model approval.
       await region.getByRole("button",{name:"Skrýt podklad",exact:true}).click();
       await region.getByRole("button",{name:"Zobrazit podklad otázky",exact:true}).click();
       assert.equal(await consent.isChecked(),false);
       assert.equal(await submit.isDisabled(),true);
       approvedText=await region.getByRole("textbox",{name:"Přesný obsah AI podkladu",exact:true}).inputValue();
       const approvedEvidence=JSON.parse(approvedText).evidence;
       await consent.check();
       await submit.click();
       await modelUi.getByText("Syntetický modelový výsledek.",{exact:true}).waitFor({state:"visible"});
       if(fixtureError)throw fixtureError;
       assert.equal(calls.length,13);
       assert.equal(await consent.isChecked(),false);
       assert.equal(await submit.isDisabled(),true);
       for(const evidence of approvedEvidence){
         const row=modelUi.locator('[data-model-evidence="'+evidence.id+'"]');
         assert.equal(await row.getByText(evidence.detail,{exact:true}).count(),1);
       }
       // An actual rejected model response must replace the old interpretation
       // with the exact existing evidence; never retry implicitly.
       mode="approved-context";
       await consent.check();
       await submit.click();
       const fallback=modelUi.getByRole("region",{name:"Původní zjištění FinanceOS",exact:true});
       await fallback.waitFor({state:"visible"});
       assert.equal(await modelUi.getByText("Syntetický modelový výsledek.",{exact:true}).count(),0);
       assert.equal(await modelUi.getByText("Neověřená interpretace modelu",{exact:true}).count(),0);
       assert.equal(await modelUi.getByRole("alert").count(),1);
       assert.equal(await fallback.locator("[data-model-fallback-evidence]").count(),approvedEvidence.length);
       for(const evidence of approvedEvidence){
         const row=fallback.locator('[data-model-fallback-evidence="'+evidence.id+'"]');
         assert.equal(await row.getByText(evidence.detail,{exact:true}).count(),1);
       }
       assert.equal(calls.length,14);
       assert.equal(await consent.isChecked(),false);
       assert.equal(await submit.isDisabled(),true);
       // Also exercise the independent browser guard on a schema-valid but
       // tampered response. Authorization remains real, inference intercepted.
       const approvedUrl=app.base+"/api/analyst/model-probe?scenario=approved";
       await page.route(approvedUrl,route=>route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({schema:"financeos-approved-model-analysis-v1",model,summary:"Výnos 987654321 Kč.",evidenceIds:approvedEvidence.map(e=>e.id)})}));
       await consent.check();
       await submit.click();
       await modelUi.getByRole("alert").filter({hasText:"Číselné věty modelu neodpovídají"}).waitFor({state:"visible"});
       assert.equal(await fallback.locator("[data-model-fallback-evidence]").count(),approvedEvidence.length);
       assert.equal(await modelUi.getByText("Výnos 987654321 Kč.",{exact:true}).count(),0);
       assert.equal(calls.length,14);
       await page.unroute(approvedUrl);
       mode="approved";
       await consent.check();
       await submit.click();
       await modelUi.getByText("Syntetický modelový výsledek.",{exact:true}).waitFor({state:"visible"});
       assert.equal(await fallback.count(),0);
       assert.equal(calls.length,15);
       assert.equal(await consent.isChecked(),false);
       approvedBrowser=true;
     }finally{await browser.close();}
   }
   assert.ok(calls.every(body=>!JSON.stringify(body).includes("PRIVATE_INPUT")));
   return {disabledByDefault:true,crossOriginRejected:true,syntheticOnly:true,upstreamErrorRedacted:true,partialRejected:true,redirectBlocked:true,recovered:true,structuredResponse:true,invalidEvidenceRejected:true,financialOptIn:true,previewDenied:true,exactApprovedPayload:true,staleApprovalRejected:true,replayRejected:true,unsupportedNumericLiteralRejected:true,misattributedNumericContextRejected:true,approvedBrowser,exactFallbackAndRecovery:approvedBrowser,fixtureRequests:calls.length};
 }finally{
   try{if(app)await app.stop();}
   finally{fixture.closeAllConnections();await new Promise((resolve,reject)=>fixture.close(e=>e?reject(e):resolve()));}
 }
}
