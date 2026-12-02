// Synthetic analyst security and responsive-layout review in isolated CI.
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {createServer} from "node:net";
import {request} from "node:http";
import {mkdtemp,mkdir,rm,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import {createRequire} from "node:module";
import {setTimeout as sleep} from "node:timers/promises";
import {seedBenchmarkDatabase} from "./benchmark-fixture.mjs";

assert.equal(process.env.GITHUB_ACTIONS,"true");
assert.equal(process.platform,"linux");
assert.equal(process.argv.length,3);
const {chromium}=createRequire(join(resolve(process.argv[2]),"package.json"))("playwright");
const root=await mkdtemp(join(tmpdir(),"financeos-analyst-review-"));
const file=join(root,"financeos.sqlite");
const outputDir=resolve("analyst-review");
const report={schema:"financeos-analyst-review-v1",success:false,checks:[]};
let child,closed,browser,logs="";
async function stop(){
 if(!child)return;
 if(child.exitCode===null&&child.signalCode===null){
  try{process.kill(-child.pid,"SIGTERM");}catch(e){if(e.code!=="ESRCH")throw e;}
  await Promise.race([closed,sleep(5000)]);
 }
 if(child.exitCode===null&&child.signalCode===null){
  try{process.kill(-child.pid,"SIGKILL");}catch(e){if(e.code!=="ESRCH")throw e;}
  await Promise.race([closed,sleep(5000)]);
 }
 assert.ok(child.exitCode!==null||child.signalCode!==null);
 child=null;
}
const raw=(base,path,headers={})=>new Promise((resolve,reject)=>{
 const req=request(base+path,{headers,timeout:15000},res=>{
  let body="";res.setEncoding("utf8");res.on("data",v=>{body+=v;});
  res.on("end",()=>resolve({status:res.statusCode,headers:res.headers,body}));
 });
 req.on("error",reject);req.on("timeout",()=>req.destroy(Error("Request timeout")));req.end();
});
try{
 await mkdir(outputDir,{recursive:true});
 const socket=createServer();
 await new Promise((ok,fail)=>{socket.once("error",fail);socket.listen(0,"127.0.0.1",ok);});
 const port=socket.address().port,base="http://127.0.0.1:"+port,host=new URL(base).host;
 await new Promise((ok,fail)=>socket.close(e=>e?fail(e):ok()));
 assert.notEqual(port,3000);
 child=spawn(process.execPath,[resolve("node_modules/next/dist/bin/next"),"start","--hostname","127.0.0.1","--port",String(port)],{
  env:{...process.env,FINANCEOS_DATA_DIR:root,FINANCEOS_PREVIEW:"0",FINANCEOS_EXTERNAL_PRICE_FETCH:"off",FINANCEOS_LOCAL_MODEL_ENABLED:"0",FINANCEOS_LOCAL_MODEL_FINANCIAL_DATA:"0",FINANCEOS_LOCAL_MODEL:"",NEXT_TELEMETRY_DISABLED:"1"},
  detached:true,stdio:["ignore","pipe","pipe"]
 });
 let failed;
 closed=new Promise(ok=>{child.once("close",ok);child.once("error",e=>{failed=e;ok();});});
 for(const stream of [child.stdout,child.stderr])stream.on("data",v=>{logs=(logs+v.toString()).slice(-4000);});
 const deadline=Date.now()+60000;
 let ready=false;
 while(Date.now()<deadline){
  if(failed||child.exitCode!==null||child.signalCode!==null)throw Error("Server failed: "+logs);
  try{const r=await fetch(base+"/",{signal:AbortSignal.timeout(1000)});if(r.ok){await r.text();ready=true;break;}}catch{}
  await sleep(250);
 }
 assert.ok(ready);
 const now=new Date(),date=n=>new Date(now.getTime()-n*86400000).toISOString().slice(0,10);
 report.fixture=seedBenchmarkDatabase(file,{accounts:4,assets:20,transactions:2000,days:730},date(0));
 const start=date(60),end=date(30),range="?start="+start+"&end="+end;
 const endpoints=[
  ["/api/analyst/local?months=3","/api/analyst/local?months=4"],
  ["/api/analyst/cash-flow-comparison?months=3","/api/analyst/cash-flow-comparison?months=3&months=6"],
  ["/api/analyst/trade-activity?months=3","/api/analyst/trade-activity?months=0"],
  ["/api/analyst/capital-activity?months=3","/api/analyst/capital-activity?months=3&extra=1"],
  ["/api/analyst/historical-concentration"+range,"/api/analyst/historical-concentration?start="+end+"&end="+start],
  ["/api/analyst/historical-positions"+range,"/api/analyst/historical-positions"+range+"&start="+start],
  ["/api/reference/czech-annual-cpi","/api/reference/czech-annual-cpi?refresh=1"]
 ];
 let denied=0;
 for(const [path,bad] of endpoints){
  for(const headers of [{Host:"example.invalid"},{Origin:"https://example.invalid"},{"Sec-Fetch-Site":"cross-site"},{Origin:"http://127.0.0.1:1"}]){
   const r=await raw(base,path,{Host:host,...headers});
   assert.equal(r.status,403,path);denied++;
  }
  const invalid=await raw(base,bad,{Host:host});
  assert.equal(invalid.status,400,bad);
  const good=await raw(base,path,{Host:host,Origin:base,"Sec-Fetch-Site":"same-origin"});
  assert.equal(good.status,200,path);
  assert.match(good.headers["cache-control"]??"",/no-store/);
  assert.equal(good.headers["x-content-type-options"],"nosniff");
  const data=JSON.parse(good.body);
  if(!path.includes("historical-positions"))assert.ok(!/bench-(account|asset|tx)-|BENCH ACCOUNT|BENCH ASSET/.test(good.body),"Identifier leakage: "+path);
  if(path.includes("czech-annual-cpi"))assert.deepEqual(data,{status:"unavailable",data:null,verifiedAt:null,lastAttempt:null});
 }
 report.checks.push({endpointPolicies:endpoints.length,rejectedRequests:denied,invalidQueries:endpoints.length,privateHeaders:true});
 browser=await chromium.launch({headless:true});
 const context=await browser.newContext({viewport:{width:1440,height:1000},locale:"cs-CZ"});
 const outbound=[],analyticsRequests=[],errors=[];
 await context.route("**/*",route=>{
  const url=new URL(route.request().url());
  if(url.origin!==base){outbound.push(url.origin);return route.abort();}
  if(url.pathname.startsWith("/api/analyst/"))analyticsRequests.push(url.pathname);
  return route.continue();
 });
 const page=await context.newPage();page.on("pageerror",error=>errors.push(error.message));
 assert.ok((await page.goto(base+"/analyst",{waitUntil:"load",timeout:60000}))?.ok());
 const trades=page.getByRole("region",{name:"Investiční aktivita",exact:true});
 const capital=page.getByRole("region",{name:"Externí kapitálové toky",exact:true});
 const concentration=page.getByRole("region",{name:"Historická koncentrace oceněných instrumentů",exact:true});
 await trades.waitFor({state:"visible"});await capital.waitFor({state:"visible"});await concentration.waitFor({state:"visible"});
 assert.deepEqual(analyticsRequests,[],"Analysis must be explicitly requested");
 await trades.getByRole("button",{name:"Porovnat investiční aktivitu",exact:true}).click();
 await trades.getByRole("region",{name:"Měsíční investiční aktivita",exact:true}).waitFor({state:"visible"});
 await capital.getByRole("button",{name:"Porovnat kapitálové toky",exact:true}).click();
 await capital.locator("[data-capital-net]").first().waitFor({state:"visible"});
 await concentration.getByLabel("Počáteční datum koncentrace",{exact:true}).fill(start);
 await concentration.getByLabel("Koncové datum koncentrace",{exact:true}).fill(end);
 await concentration.getByRole("button",{name:"Porovnat historickou koncentraci",exact:true}).click();
 const details=concentration.getByRole("region",{name:"Historické porovnání pozic",exact:true});
 await details.waitFor({state:"visible"});
 assert.ok(!analyticsRequests.includes("/api/analyst/historical-positions"));
 await details.getByRole("button",{name:"Načíst detail historických pozic",exact:true}).click();
 await details.locator("[data-historical-position]").first().waitFor({state:"visible"});
 assert.ok(!analyticsRequests.includes("/api/analyst/model-probe"));
 await page.screenshot({path:join(outputDir,"analyst-desktop.png"),fullPage:true});
 // Verify narrow layout and containment, not aesthetic quality.
 await page.setViewportSize({width:390,height:844});
 for(const region of [trades,capital,concentration]){
  assert.ok(await region.evaluate(el=>{const r=el.getBoundingClientRect();return r.left>=-1&&r.right<=window.innerWidth+1;}),"Panel exceeds viewport");
 }
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),"Horizontal page overflow");
 await page.screenshot({path:join(outputDir,"analyst-mobile.png"),fullPage:true});
 await page.setViewportSize({width:1440,height:1000});
 await page.getByRole("button",{name:"Maskování přehledu",exact:true}).click();
 for(const region of [trades,capital,concentration,details])await region.waitFor({state:"hidden"});
 await page.getByRole("button",{name:"Vypnout maskování",exact:true}).click();
 await details.waitFor({state:"visible"});
 await page.getByRole("button",{name:"Zakrytí pracovní plochy",exact:true}).click();
 await page.getByRole("button",{name:"Odkrýt pracovní plochu",exact:true}).waitFor({state:"visible"});
 for(const region of [trades,capital,concentration,details])await region.waitFor({state:"hidden"});
 await page.reload({waitUntil:"load"});
 await page.getByRole("button",{name:"Odkrýt pracovní plochu",exact:true}).waitFor({state:"visible"});
 await trades.waitFor({state:"hidden"});
 await page.getByRole("button",{name:"Odkrýt pracovní plochu",exact:true}).click();
 await trades.waitFor({state:"visible"});
 assert.deepEqual(outbound,[]);assert.deepEqual(errors,[]);
 report.checks.push({explicitFetch:true,modelNotInvoked:true,externalRequests:outbound.length,desktop:true,mobile390:true,masked:true,curtain:true,curtainReload:true,pageErrors:errors.length});
 report.success=true;
 console.log(JSON.stringify(report,null,2));
}catch(e){report.error=String(e?.message??e).slice(0,1500);throw e;}
finally{
 await mkdir(outputDir,{recursive:true});
 await writeFile(join(outputDir,"report.json"),JSON.stringify(report,null,2)+"\n");
 try{await browser?.close();}finally{await stop();await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:200});}
}
