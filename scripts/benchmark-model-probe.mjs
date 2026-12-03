import assert from "node:assert/strict";
import {createServer} from "node:http";
import {join} from "node:path";
import {createRequire} from "node:module";
import {DatabaseSync} from "node:sqlite";
import {seedBenchmarkDatabase} from "./benchmark-fixture.mjs";
import {evaluationCases} from "../lib/shared/ai-evaluation-cases.ts";
import {buildLocalQuestionHandoff} from "../lib/shared/local-analysis.ts";
const model="financeos-test:1";
const prompt="Fiktivní příklad: cílová částka je 100 Kč, naspořeno je 40 Kč. Kolik chybí? Odpověz jednou krátkou větou česky.";
const expected={model,stream:false,think:false,keep_alive:0,messages:[{role:"user",content:prompt}],options:{temperature:0,num_predict:128,num_ctx:2048}};

/** Own the fixed loopback port before enabling the model. Never send a
 * request to an existing Ollama process; a port collision fails the test. */
export async function checkModelProbe(start,dir,asOf,browserDir){
 assert.ok(dir&&/financeos-bench-model-/.test(dir),"Isolated benchmark profile required");
 let mode="ok",calls=[],redirects=0,app,fixtureError,approvedText,inventoryCalls=0,benchmarkCalls=0;
 const fixture=createServer(async(req,res)=>{
   try{
     if(req.url==="/redirect-target"){redirects++;res.writeHead(500).end();return;}
     if(req.url==="/api/tags"){
       assert.equal(req.method,"GET");inventoryCalls++;
       res.writeHead(200,{"Content-Type":"application/json"}).end(JSON.stringify({models:[{name:model,digest:"a".repeat(64),size:4000000000,details:{private:"PRIVATE_INPUT"}},{name:"cloud:1",digest:"b".repeat(64),size:1}]}));return;
     }
     assert.equal(req.method,"POST");assert.equal(req.url,"/api/chat");
     const chunks=[];let bytes=0;
     for await(const chunk of req){bytes+=chunk.length;assert.ok(bytes<=32768);chunks.push(chunk);}
     const body=JSON.parse(Buffer.concat(chunks).toString("utf8"));
     calls.push(body);
     if(mode==="benchmark"){
       const c=evaluationCases()[benchmarkCalls++];assert.ok(c);
       assert.equal(body.model,model);assert.equal(body.messages.length,2);
       assert.equal(body.messages[0].role,"system");
       assert.ok(body.messages[1].content.startsWith(JSON.stringify(c.handoff,null,2)));
       res.writeHead(200,{"Content-Type":"application/json"}).end(JSON.stringify({model,done:true,done_reason:"stop",message:{role:"assistant",content:JSON.stringify({summary:"Fiktivní benchmark.",evidenceIds:c.handoff.evidence.map(e=>e.id)})}}));return;
     }
     if(mode==="approved"||mode==="approved-bad"||mode==="approved-budget"||mode==="approved-portfolio"||mode==="approved-income"||mode==="approved-simulation"){
       assert.equal(body.model,model);assert.equal(body.stream,false);assert.equal(body.tools,undefined);
       assert.equal(body.messages.length,1);assert.equal(body.messages[0].role,"user");
       const ids=mode==="approved-simulation"?["simulation-capital","simulation-income"]:mode==="approved-income"?["income-dividends","income-interest","income-withholding"]:mode==="approved-portfolio"?["portfolio-capital","portfolio-return"]:mode==="approved-budget"?["budget-totals"]:["concentration","freshness"];
       const format={type:"object",additionalProperties:false,required:["summary","evidenceIds"],properties:{summary:{type:"string",minLength:1,maxLength:1200},evidenceIds:{type:"array",items:{type:"string",enum:ids},minItems:ids.length,maxItems:ids.length,uniqueItems:true}}};
       assert.deepEqual(body.format,format);
       assert.equal(body.messages[0].content,approvedText+"\nVrať pouze JSON podle schématu: "+JSON.stringify(format));
       assert.equal(body.options.num_ctx,8192);
       for(const token of ["bench-account-","bench-asset-","bench-tx-","BENCH ACCOUNT","BENCH ASSET","PRIVATE_INPUT"])
         assert.ok(!JSON.stringify(body).includes(token));
       const answer={summary:"Syntetický modelový výsledek.",evidenceIds:mode==="approved-bad"?["concentration","unknown"]:ids};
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
   assert.equal((await fetch(app.base+"/api/analyst/models")).status,403);
   assert.equal(inventoryCalls,0);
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
   assert.equal((await fetch(app.base+"/api/analyst/models")).status,403);
   assert.equal(inventoryCalls,0);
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
   // A custom question is accepted only with its canonical selected scope.
   const custom=buildLocalQuestionHandoff(await readReport(),"risk",handoff.receivedAt,"Co znamená koncentrace?");
   assert.ok(custom);
   approvedText=JSON.stringify(custom,null,2);
   const customApproval={...approval,handoff:approvedText};
   const customGrant=await grant(customApproval);
   const changedText=JSON.stringify({...custom,customQuestion:"Jiná otázka"},null,2);
   assert.equal((await approve({...customGrant,handoff:changedText})).status,409);
   assert.equal((await approve(customGrant)).status,409);
   assert.equal(calls.length,10);
   assert.equal((await approve(await grant(customApproval))).status,200);
   assert.equal(calls.length,11);
   let approvedBrowser=false;
   if(browserDir){
     const {chromium}=createRequire(join(browserDir,"package.json"))("playwright");
     const browser=await chromium.launch({headless:true});
     try{
       const context=await browser.newContext({locale:"cs-CZ"});
       await context.route("**/*",route=>new URL(route.request().url()).origin===app.base?route.continue():route.abort());
       const page=await context.newPage();
       assert.ok((await page.goto(app.base+"/analyst",{waitUntil:"load",timeout:60000}))?.ok());
       assert.equal(inventoryCalls,0);
       assert.equal((await fetch(app.base+"/api/analyst/models?url=other")).status,400);
       assert.equal((await fetch(app.base+"/api/analyst/models",{headers:{Origin:"https://example.invalid","Sec-Fetch-Site":"cross-site"}})).status,403);
       assert.equal(inventoryCalls,0);
       const center=page.locator("[data-ai-model-center]");
       await center.getByRole("button",{name:"Načíst lokální modely",exact:true}).click();
       await center.getByText("Nalezené podporované modely: 1",{exact:true}).waitFor({state:"visible"});
       assert.match(await center.innerText(),/financeos-test:1 · konfigurovaný/);
       assert.match(await center.innerText(),/4 GB na disku/);
       assert.ok(!(await center.innerText()).includes("PRIVATE_INPUT"));
       assert.equal(inventoryCalls,1);assert.equal(calls.length,11);
       const panel=page.locator("[data-local-analyst]");
       await panel.getByRole("button",{name:"Spustit lokální analýzu",exact:true}).click();
       await panel.getByRole("button",{name:"Jak koncentrované jsou moje evidované pozice?",exact:true}).click();
       const customInput=panel.getByRole("textbox",{name:"Vlastní otázka pro AI",exact:true});
       await customInput.fill("Jak mám rozumět koncentraci?");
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
       // Editing the question also discards consent and hides the previous payload.
       await consent.check();
       await customInput.fill("Co znamená největší pozice?");
       await modelUi.waitFor({state:"detached"});
       await region.getByRole("button",{name:"Zobrazit podklad otázky",exact:true}).click();
       assert.equal(await consent.isChecked(),false);
       assert.equal(await submit.isDisabled(),true);
       approvedText=await region.getByRole("textbox",{name:"Přesný obsah AI podkladu",exact:true}).inputValue();
       assert.equal(JSON.parse(approvedText).customQuestion,"Co znamená největší pozice?");
       const approvedEvidence=JSON.parse(approvedText).evidence;
       await consent.check();
       await submit.click();
       await modelUi.getByText("Syntetický modelový výsledek.",{exact:true}).waitFor({state:"visible"});
       if(fixtureError)throw fixtureError;
       assert.equal(calls.length,12);
       assert.equal(await consent.isChecked(),false);
       assert.equal(await submit.isDisabled(),true);
       for(const evidence of approvedEvidence){
         const row=modelUi.locator('[data-model-evidence="'+evidence.id+'"]');
         assert.equal(await row.getByText(evidence.detail,{exact:true}).count(),1);
       }
       const chat=page.getByRole("region",{name:"AI chat",exact:true});
       const chatInput=chat.getByRole("textbox",{name:"Otázka v AI chatu",exact:true});
       const prepareChat=chat.getByRole("button",{name:"Připravit odpověď",exact:true});
       const chatPayload=chat.getByRole("textbox",{name:"Podklad AI chatu",exact:true});
       const chatConsent=chat.locator("[data-approved-model-analysis]").getByRole("checkbox");
       const chatSubmit=chat.getByRole("button",{name:"Analyzovat schválený podklad",exact:true});
       await chatInput.fill("První otázka chatu");
       await prepareChat.click();await chatPayload.waitFor({state:"visible"});
       assert.equal(calls.length,12);assert.equal(await chatSubmit.isDisabled(),true);
       approvedText=await chatPayload.inputValue();
       assert.equal(JSON.parse(approvedText).customQuestion,"První otázka chatu");
       assert.equal(JSON.parse(approvedText).conversation,undefined);
       await chatConsent.check();await chatSubmit.click();
       await chat.locator("[data-ai-chat-turn]").first().waitFor({state:"visible"});
       assert.equal(calls.length,13);
       await chatInput.fill("Navazující otázka");
       const include=chat.getByRole("checkbox",{name:/Přidat poslední/});
       assert.equal(await include.isChecked(),false);await include.check();
       await prepareChat.click();await chatPayload.waitFor({state:"visible"});
       approvedText=await chatPayload.inputValue();
       const conversation=JSON.parse(approvedText).conversation;
       assert.deepEqual(conversation,{status:"unverified-context",excerpts:[{question:"První otázka chatu",summary:"Syntetický modelový výsledek."}]});
       assert.equal(calls.length,13);await chatConsent.check();await chatSubmit.click();
       await chat.locator("[data-ai-chat-turn]").nth(1).waitFor({state:"visible"});
       assert.equal(calls.length,14);
       await chat.getByRole("button",{name:"Nový chat",exact:true}).click();
       assert.equal(await chat.locator("[data-ai-chat-turn]").count(),0);
       assert.equal(await include.isDisabled(),true);
       await chat.getByRole("button",{name:"Chat 1",exact:true}).click();
       assert.equal(await chat.locator("[data-ai-chat-turn]").count(),2);
       assert.equal(await include.isChecked(),false);
       assert.equal(calls.length,14);
       // Independent known CZK budget evidence in the temporary profile only.
       const budgetDb=new DatabaseSync(file);
       try{
         const tx=budgetDb.prepare("INSERT INTO transactions(id,provider,account_id,external_id,kind,occurred_at,currency,amount,amount_czk,category,flow_scope,note) VALUES(?,'trading212','bench-account-0',?,'expense',?,'CZK',?,?,?,'not_applicable','PRIVATE_INPUT')");
         const day=(asOf??"2026-01-01")+"T00:00:00Z";
         for(const [id,amount,category] of [["chat-spend",-100,"card_spend:private"],["chat-refund",20,"card_refund:private"],["chat-cashback",10,"card_cashback"]])tx.run(id,id,day,amount,amount,category);
       }finally{budgetDb.close();}
       const budget=await fetch(app.base+"/api/analyst/budget",{cache:"no-store"});
       assert.equal(budget.status,200);
       const budgetReport=await budget.json();
       assert.equal(budgetReport.schema,"financeos-budget-analysis-v1");
       assert.deepEqual(budgetReport.findings.map(f=>f.id),["budget-totals"]);
       assert.match(budgetReport.findings[0].detail,/Čisté cash flow: -70,00 Kč/);
       assert.ok(!JSON.stringify(budgetReport).includes("private"));
       assert.equal((await fetch(app.base+"/api/analyst/budget?months=12")).status,400);
       assert.equal((await fetch(app.base+"/api/analyst/budget",{headers:{Origin:"https://example.invalid","Sec-Fetch-Site":"cross-site"}})).status,403);
       await chat.getByRole("combobox",{name:"Téma chatu",exact:true}).selectOption("budget");
       assert.equal(await include.isDisabled(),true);
       await chatInput.fill("Kolik jsem ušetřil?");
       await prepareChat.click();await chatPayload.waitFor({state:"visible"});
       approvedText=await chatPayload.inputValue();
       assert.deepEqual(JSON.parse(approvedText).evidence,budgetReport.findings);
       assert.equal(JSON.parse(approvedText).reportSchema,"financeos-budget-analysis-v1");
       mode="approved-budget";await chatConsent.check();await chatSubmit.click();
       await chat.locator("[data-ai-chat-turn]").nth(2).waitFor({state:"visible"});
       assert.equal(calls.length,15);
       const budgetView=chat.locator("[data-ai-chat-turn]").nth(2).locator("[data-ai-financial-result]");
       await budgetView.waitFor({state:"visible"});assert.match(await budgetView.innerText(),/-70,00 Kč/);
       const portfolioResponse=await fetch(app.base+"/api/analyst/portfolio",{cache:"no-store"});
       assert.equal(portfolioResponse.status,200);
       const portfolioReport=await portfolioResponse.json();
       assert.equal(portfolioReport.schema,"financeos-portfolio-analysis-v1");
       assert.deepEqual(portfolioReport.findings.map(f=>f.id),["portfolio-capital","portfolio-return"]);
       const capitalDetail=portfolioReport.findings[0].detail;
       assert.match(capitalDetail,/200\s000,00 Kč/);
       assert.match(capitalDetail,/Vklady: 800,00 Kč/);
       assert.match(capitalDetail,/Výběry: 200,00 Kč/);
       assert.match(capitalDetail,/Čisté vklady: 600,00 Kč/);
       assert.ok(!JSON.stringify(portfolioReport).includes("BENCH ACCOUNT"));
       assert.equal((await fetch(app.base+"/api/analyst/portfolio?scope=all")).status,400);
       assert.equal((await fetch(app.base+"/api/analyst/portfolio",{headers:{Origin:"https://example.invalid","Sec-Fetch-Site":"cross-site"}})).status,403);
       await chat.getByRole("combobox",{name:"Téma chatu",exact:true}).selectOption("portfolio");
       await chatInput.fill("Jaká je hodnota investic?");
       await prepareChat.click();await chatPayload.waitFor({state:"visible"});
       approvedText=await chatPayload.inputValue();
       assert.deepEqual(JSON.parse(approvedText).evidence,portfolioReport.findings);
       assert.equal(JSON.parse(approvedText).reportSchema,"financeos-portfolio-analysis-v1");
       mode="approved-portfolio";await chatConsent.check();await chatSubmit.click();
       await chat.locator("[data-ai-chat-turn]").nth(3).waitFor({state:"visible"});
       assert.equal(calls.length,16);
       const portfolioView=chat.locator("[data-ai-chat-turn]").nth(3).locator("[data-ai-financial-result]");
       await portfolioView.waitFor({state:"visible"});assert.match(await portfolioView.innerText(),/200\s000,00 Kč/);
       const incomeDb=new DatabaseSync(file);
       try{
         const tx=incomeDb.prepare("INSERT INTO transactions(id,provider,account_id,external_id,kind,occurred_at,currency,amount,amount_czk,category,flow_scope,note) VALUES(?,'trading212','bench-account-0',?,?,?,'CZK',?,?,?,'not_applicable','PRIVATE_INPUT')");
         const day=new Date().toISOString().slice(0,10)+"T00:00:00Z";
         for(const [id,kind,amount,category] of [["chat-interest","interest",25,null],["chat-interest-missing","interest",null,null],["chat-withholding","fee",-7,"withholding_tax"]])tx.run(id,id,kind,day,amount??1,amount,category);
       }finally{incomeDb.close();}
       const incomeResponse=await fetch(app.base+"/api/analyst/income",{cache:"no-store"});
       assert.equal(incomeResponse.status,200);
       const incomeReport=await incomeResponse.json();
       assert.equal(incomeReport.schema,"financeos-income-analysis-v1");
       assert.deepEqual(incomeReport.findings.map(f=>f.id),["income-dividends","income-interest","income-withholding"]);
       assert.equal(incomeReport.findings[1].status,"attention");
       assert.match(incomeReport.findings[1].detail,/Letos: 25,00 Kč/);
       assert.match(incomeReport.findings[1].detail,/bez částky v Kč: 1/);
       assert.match(incomeReport.findings[2].detail,/Letos: -7,00 Kč/);
       assert.ok(!JSON.stringify(incomeReport).includes("PRIVATE_INPUT"));
       assert.equal((await fetch(app.base+"/api/analyst/income?scope=all")).status,400);
       assert.equal((await fetch(app.base+"/api/analyst/income",{headers:{Origin:"https://example.invalid","Sec-Fetch-Site":"cross-site"}})).status,403);
       await chat.getByRole("combobox",{name:"Téma chatu",exact:true}).selectOption("income");
       await chatInput.fill("Jaké jsou evidované úroky?");
       await prepareChat.click();await chatPayload.waitFor({state:"visible"});
       approvedText=await chatPayload.inputValue();
       assert.deepEqual(JSON.parse(approvedText).evidence,incomeReport.findings);
       assert.equal(JSON.parse(approvedText).reportSchema,"financeos-income-analysis-v1");
       mode="approved-income";await chatConsent.check();await chatSubmit.click();
       await chat.locator("[data-ai-chat-turn]").nth(4).waitFor({state:"visible"});
       assert.equal(calls.length,17);
       const incomeView=chat.locator("[data-ai-chat-turn]").nth(4).locator("[data-ai-financial-result]");
       await incomeView.waitFor({state:"visible"});assert.match(await incomeView.innerText(),/25,00 Kč/);assert.match(await incomeView.innerText(),/-7,00 Kč/);
       assert.equal((await fetch(app.base+"/api/analyst/financial-view?topic=all")).status,400);
       assert.equal((await fetch(app.base+"/api/analyst/financial-view?topic=budget",{headers:{Origin:"https://example.invalid","Sec-Fetch-Site":"cross-site"}})).status,403);
       await chat.getByRole("combobox",{name:"Téma chatu",exact:true}).selectOption("simulation");
       await chatInput.fill("Jaký kapitál budu mít?");
       assert.equal(await prepareChat.isDisabled(),true);
       const scenarioFields=[["Počáteční kapitál (Kč)","100000"],["Měsíční vklad (Kč)","1000"],["Horizont (roky)","10"],["Předpokládaný roční výnos (%)","0"],["Předpokládaná roční inflace (%)","0"],["Roční růst vkladů (%)","0"],["Roční míra výběru (%)","3"],["Cílový měsíční příjem v dnešních Kč","500"]];
       for(const [name,value] of scenarioFields)await chat.getByRole("spinbutton",{name,exact:true}).fill(value);
       await prepareChat.click();await chatPayload.waitFor({state:"visible"});
       approvedText=await chatPayload.inputValue();
       const scenario=JSON.parse(approvedText);
       assert.equal(scenario.reportSchema,"financeos-simulation-analysis-v1");
       assert.equal(scenario.simulation.initialCzk,100000);
       assert.match(scenario.evidence[0].detail,/220\s000,00 Kč/);
       assert.match(scenario.evidence[1].detail,/550,00 Kč/);
       assert.match(scenario.evidence[1].detail,/měsíc 100/);
       const simulationApproval={model,confirmed:true,handoff:approvedText};
       const simulationGrant=await grant(simulationApproval);
       const forged={...scenario,simulation:{...scenario.simulation,initialCzk:200000}};
       assert.equal((await authorize({...simulationApproval,handoff:JSON.stringify(forged,null,2)})).status,409);
       assert.equal((await approve({...simulationGrant,handoff:JSON.stringify(forged,null,2)})).status,409);
       assert.equal((await approve(simulationGrant)).status,409);
       assert.equal(calls.length,17);
       await chatConsent.check();
       await chat.getByRole("spinbutton",{name:"Měsíční vklad (Kč)",exact:true}).fill("2000");
       await chatPayload.waitFor({state:"detached"});
       await prepareChat.click();await chatPayload.waitFor({state:"visible"});
       assert.equal(await chatConsent.isChecked(),false);
       approvedText=await chatPayload.inputValue();
       assert.match(JSON.parse(approvedText).evidence[0].detail,/340\s000,00 Kč/);
       mode="approved-simulation";await chatConsent.check();await chatSubmit.click();
       await chat.locator("[data-ai-chat-turn]").nth(5).waitFor({state:"visible"});
       assert.equal(calls.length,18);
       const rich=chat.locator("[data-ai-chat-turn]").nth(5).locator("[data-ai-simulation-result]");
       await rich.waitFor({state:"visible"});
       assert.match(await rich.innerText(),/340\s000,00 Kč/);
       await rich.getByText("Roční tabulka (11 bodů)",{exact:true}).click();
       assert.equal(await rich.locator("tbody tr").count(),11);
       assert.equal(await rich.getByRole("img").count(),1);
       // Suggestions are local and optional: no evidence read or model call
       // until an explicit preparation, and choosing a new scope drops consent.
       const routeTopic=chat.getByRole("combobox",{name:"Téma chatu",exact:true});
       let automaticRequests=0;
       const observe=request=>{if(new URL(request.url()).pathname.startsWith("/api/analyst/"))automaticRequests++;};
       page.on("request",observe);
       try{
         await chatInput.fill("Kolik dividend a výdajů mám?");
         const hints=chat.locator("[data-ai-topic-hints]");
         assert.equal(await hints.getByText("Několik možných témat",{exact:true}).count(),1);
         assert.equal(await routeTopic.inputValue(),"simulation");
         await hints.getByRole("button",{name:"Použít téma: Dividendy, investiční úroky nebo srážková daň",exact:true}).click();
         assert.equal(await routeTopic.inputValue(),"income");
         assert.equal(await chatPayload.count(),0);
         assert.equal(automaticRequests,0);assert.equal(calls.length,18);
         await chatInput.fill("A co dál?");
         assert.equal(await hints.getByText("Bez jednoznačného návrhu tématu",{exact:true}).count(),1);
         assert.equal(await routeTopic.inputValue(),"income");
         await chatInput.fill("Kolik dividend?");
         await prepareChat.click();await chatPayload.waitFor({state:"visible"});
         await chatConsent.check();
         const readsBefore=automaticRequests;
         await chatInput.fill("Jaká je hodnota portfolia?");
         await chatPayload.waitFor({state:"detached"});
         await hints.getByRole("button",{name:"Použít téma: Evidovaná hodnota investic, kapitál nebo výnos",exact:true}).click();
         assert.equal(await routeTopic.inputValue(),"portfolio");
         assert.equal(automaticRequests,readsBefore);assert.equal(calls.length,18);
         await prepareChat.click();await chatPayload.waitFor({state:"visible"});
         assert.equal(await chatConsent.isChecked(),false);
         assert.equal(JSON.parse(await chatPayload.inputValue()).reportSchema,"financeos-portfolio-analysis-v1");
         assert.equal(calls.length,18);
         await routeTopic.selectOption("simulation");
         await chatInput.fill("Za 20 let při investování 8 000 Kč měsíčně a ročním výnosu 10 %");
         const suggestions=chat.locator("[data-ai-simulation-suggestions]");
         await suggestions.getByText("Návrh parametrů z otázky (3/8)",{exact:true}).waitFor({state:"visible"});
         const horizon=chat.getByRole("spinbutton",{name:"Horizont (roky)",exact:true});
         const contribution=chat.getByRole("spinbutton",{name:"Měsíční vklad (Kč)",exact:true});
         const initial=chat.getByRole("spinbutton",{name:"Počáteční kapitál (Kč)",exact:true});
         assert.equal(await horizon.inputValue(),"10");
         assert.equal(await contribution.inputValue(),"2000");
         const readsBeforeExtract=automaticRequests;
         await suggestions.getByRole("button",{name:"Nahradit předpoklady návrhem",exact:true}).click();
         assert.equal(await horizon.inputValue(),"20");assert.equal(await contribution.inputValue(),"8000");
         assert.equal(await initial.inputValue(),"");
         assert.equal(await chat.getByRole("spinbutton",{name:"Předpokládaný roční výnos (%)",exact:true}).inputValue(),"10");
         assert.equal(await prepareChat.isDisabled(),true);
         assert.equal(await chatPayload.count(),0);
         assert.equal(automaticRequests,readsBeforeExtract);assert.equal(calls.length,18);
         await chatInput.fill("Počáteční kapitál 100 000 Kč, měsíční vklad 1 000 Kč, za 10 let, roční výnos 0 %, roční inflace 0 %, roční růst vkladů 0 %, roční míra výběru 3 %, cílový měsíční příjem v dnešních cenách 500 Kč");
         await suggestions.getByText("Návrh parametrů z otázky (8/8)",{exact:true}).waitFor({state:"visible"});
         await suggestions.getByRole("button",{name:"Nahradit předpoklady návrhem",exact:true}).click();
         await prepareChat.click();await chatPayload.waitFor({state:"visible"});
         assert.equal(await chatConsent.isChecked(),false);
         const extractedScenario=JSON.parse(await chatPayload.inputValue());
         assert.equal(extractedScenario.simulation.initialCzk,100000);
         assert.match(extractedScenario.evidence[0].detail,/220\s000,00 Kč/);
         assert.equal(automaticRequests,readsBeforeExtract);assert.equal(calls.length,18);
       }finally{page.off("request",observe);}
       await chat.getByRole("button",{name:"Zahodit podklad",exact:true}).click();
       page.once("dialog",dialog=>dialog.accept("Syntetická historie"));
       await chat.getByRole("button",{name:"Přejmenovat chat",exact:true}).click();
       page.once("dialog",dialog=>dialog.accept());
       await chat.getByRole("button",{name:"Uložit historii",exact:true}).click();
       await chat.getByText("Historie uložena.",{exact:true}).waitFor({state:"visible"});
       const stored=await (await fetch(app.base+"/api/analyst/history")).json();
       assert.equal(stored.history.threads[0].title,"Syntetická historie");
       assert.equal(stored.history.threads[0].turns.length,6);
       assert.equal(stored.history.threads[0].turns[5].simulation.monthlyContributionCzk,2000);
       assert.equal(stored.history.threads[0].turns[2].financialView.values.net,-70);
       assert.equal(stored.history.threads[0].turns[4].financialView.values["tax-current"],-7);
       assert.equal((await fetch(app.base+"/api/analyst/history",{headers:{Origin:"https://example.invalid","Sec-Fetch-Site":"cross-site"}})).status,403);
       await page.reload();
       const restoredChat=page.getByRole("region",{name:"AI chat",exact:true});
       assert.equal(await restoredChat.locator("[data-ai-chat-turn]").count(),0);
       page.once("dialog",dialog=>dialog.accept());
       await restoredChat.getByRole("button",{name:"Načíst historii",exact:true}).click();
       await restoredChat.getByText("Historie načtena.",{exact:true}).waitFor({state:"visible"});
       assert.equal(await restoredChat.locator("[data-ai-chat-turn]").count(),6);
       assert.equal(await restoredChat.locator("[data-ai-financial-result]").count(),3);
       const restoredRich=restoredChat.locator("[data-ai-chat-turn]").nth(5).locator("[data-ai-simulation-result]");
       await restoredRich.waitFor({state:"visible"});
       assert.match(await restoredRich.innerText(),/340\s000,00 Kč/);
       assert.equal(await restoredChat.getByText("Syntetická historie",{exact:true}).count(),1);
       assert.equal(await restoredChat.getByRole("checkbox",{name:/Přidat poslední/}).isChecked(),false);
       page.once("dialog",dialog=>dialog.accept());
       await restoredChat.getByRole("button",{name:"Smazat uloženou historii",exact:true}).click();
       await restoredChat.getByText("Uložená historie smazána.",{exact:true}).waitFor({state:"visible"});
       assert.equal((await (await fetch(app.base+"/api/analyst/history")).json()).revision,null);
       assert.equal(calls.length,18);
       const profilePanel=restoredChat.locator("[data-ai-personal-profile]");
       await profilePanel.getByText("Osobní profil AI",{exact:true}).click();
       await profilePanel.getByRole("spinbutton",{name:"Profil: Cílový měsíční vklad (Kč)",exact:true}).fill("5000");
       await profilePanel.getByRole("combobox",{name:"Styl odpovědi profilu",exact:true}).selectOption("detailed");
       await profilePanel.getByRole("textbox",{name:"Vlastní strategie profilu",exact:true}).fill("Fiktivní strategie");
       page.once("dialog",dialog=>dialog.accept());
       await profilePanel.getByRole("button",{name:"Uložit profil",exact:true}).click();
       await profilePanel.getByText("Profil uložen.",{exact:true}).waitFor({state:"visible"});
       const storedProfile=await (await fetch(app.base+"/api/analyst/profile")).json();
       assert.equal(storedProfile.profile.monthlyInvestmentCzk,5000);
       assert.equal((await fetch(app.base+"/api/analyst/profile",{headers:{Origin:"https://example.invalid","Sec-Fetch-Site":"cross-site"}})).status,403);
       await page.reload();
       const personalChat=page.getByRole("region",{name:"AI chat",exact:true});
       const personalPanel=personalChat.locator("[data-ai-personal-profile]");
       await personalPanel.getByText("Osobní profil AI",{exact:true}).click();
       assert.equal(await personalPanel.getByRole("spinbutton",{name:"Profil: Cílový měsíční vklad (Kč)",exact:true}).inputValue(),"");
       page.once("dialog",dialog=>dialog.accept());
       await personalPanel.getByRole("button",{name:"Načíst profil",exact:true}).click();
       await personalPanel.getByText("Profil načten.",{exact:true}).waitFor({state:"visible"});
       const attach=personalChat.getByRole("checkbox",{name:"Přidat osobní profil k této odpovědi jako deklarované preference.",exact:true});
       assert.equal(await attach.isChecked(),false);
       await personalChat.getByRole("textbox",{name:"Otázka v AI chatu",exact:true}).fill("Jaká je koncentrace?");
       await personalChat.getByRole("button",{name:"Připravit odpověď",exact:true}).click();
       const personalPayload=personalChat.getByRole("textbox",{name:"Podklad AI chatu",exact:true});
       await personalPayload.waitFor({state:"visible"});
       assert.equal(JSON.parse(await personalPayload.inputValue()).preferences,undefined);
       await attach.check();await personalPayload.waitFor({state:"detached"});
       await personalChat.getByRole("button",{name:"Připravit odpověď",exact:true}).click();
       await personalPayload.waitFor({state:"visible"});
       approvedText=await personalPayload.inputValue();
       assert.deepEqual(JSON.parse(approvedText).preferences,{status:"user-declared-context",profile:storedProfile.profile});
       mode="approved";
       await personalChat.locator("[data-approved-model-analysis]").getByRole("checkbox").check();
       await personalChat.getByRole("button",{name:"Analyzovat schválený podklad",exact:true}).click();
       await personalChat.locator("[data-ai-chat-turn]").first().waitFor({state:"visible"});
       assert.equal(calls.length,19);assert.equal(await attach.isChecked(),false);
       page.once("dialog",dialog=>dialog.accept());
       await personalPanel.getByRole("button",{name:"Smazat profil",exact:true}).click();
       await personalPanel.getByText("Profil smazán.",{exact:true}).waitFor({state:"visible"});
       assert.equal((await (await fetch(app.base+"/api/analyst/profile")).json()).revision,null);
       const benchmarkCenter=page.locator("[data-ai-model-center]");
       await benchmarkCenter.getByRole("button",{name:"Načíst lokální modely",exact:true}).click();
       const bench=benchmarkCenter.locator("[data-ai-benchmark-center]");
       await bench.waitFor({state:"visible"});
       assert.equal(await bench.getByRole("button",{name:"Spustit benchmark",exact:true}).isDisabled(),true);
       const request={model,digest:"a".repeat(64),variant:"evidence-first",caseId:"risk-concentration",confirmed:true};
       const send=(data,headers={})=>fetch(app.base+"/api/analyst/benchmark",{method:"POST",headers:{"Content-Type":"application/json",...headers},body:JSON.stringify(data)});
       assert.equal((await send({...request,prompt:"PRIVATE_INPUT"})).status,400);
       assert.equal((await send(request,{Origin:"https://example.invalid","Sec-Fetch-Site":"cross-site"})).status,403);
       assert.equal((await send({...request,digest:"b".repeat(64)})).status,409);
       assert.equal(calls.length,19);
       mode="benchmark";
       await bench.getByRole("combobox",{name:"Instrukce benchmarku",exact:true}).selectOption("evidence-first");
       await bench.getByRole("checkbox").check();
       await bench.getByRole("button",{name:"Spustit benchmark",exact:true}).click();
       await bench.getByText("Benchmark dokončen.",{exact:true}).waitFor({state:"visible",timeout:60000});
       assert.equal(benchmarkCalls,24);assert.equal(calls.length,43);
       assert.match(await bench.innerText(),/24\/24/);
       assert.equal(await bench.getByRole("table").count(),1);
       assert.equal(await bench.getByRole("checkbox").isChecked(),false);
       approvedBrowser=true;
     }finally{await browser.close();}
   }
   assert.ok(calls.every(body=>!JSON.stringify(body).includes("PRIVATE_INPUT")));
   return {disabledByDefault:true,crossOriginRejected:true,syntheticOnly:true,upstreamErrorRedacted:true,partialRejected:true,redirectBlocked:true,recovered:true,structuredResponse:true,invalidEvidenceRejected:true,financialOptIn:true,previewDenied:true,exactApprovedPayload:true,staleApprovalRejected:true,replayRejected:true,approvedBrowser,fixtureRequests:calls.length};
 }finally{
   try{if(app)await app.stop();}
   finally{fixture.closeAllConnections();await new Promise((resolve,reject)=>fixture.close(e=>e?reject(e):resolve()));}
 }
}
