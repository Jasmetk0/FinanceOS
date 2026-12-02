import {createRecoveryRehearsal} from "./recovery-rehearsal.mjs";
import {createUpgradeCheckpoint} from "./upgrade-checkpoint.mjs";
import {inspectCheckpoint} from "./inspect-checkpoint.mjs";
import {buildPreviewDemo} from "./preview-demo-fixture.mjs";
import assert from "node:assert/strict";
import {spawn,spawnSync} from "node:child_process";
import {createServer} from "node:net";
import {mkdtemp, mkdir, writeFile, readFile, readdir, rm, stat} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import {setTimeout as sleep} from "node:timers/promises";

const root=await mkdtemp(join(tmpdir(),"financeos-preview-smoke-"));
const original=join(root,"original"),temp=join(root,"temp");
let child,closed,output="",stopped=false;
const windows=process.platform==="win32";
async function freePort(){
 const server=createServer();
 await new Promise((ok,fail)=>{server.once("error",fail);server.listen(0,"127.0.0.1",ok);});
 const port=server.address().port;
 await new Promise((ok,fail)=>server.close(e=>e?fail(e):ok()));
 assert.notEqual(port,3000);
 return port;
}
async function stop(){
 if(!child)return;
 if(child.exitCode===null&&child.signalCode===null){
   if(windows){
     const result=spawnSync("taskkill.exe",["/PID",String(child.pid),"/T","/F"],{windowsHide:true,timeout:10000});
     if(result.status!==0&&child.exitCode===null)throw Error("Could not stop preview process tree.");
   }else{
     try{process.kill(-child.pid,"SIGTERM");}catch(error){if(error.code!=="ESRCH")throw error;}
   }
 }
 await Promise.race([closed,sleep(10000)]);
 if(child.exitCode===null&&child.signalCode===null){
   if(!windows){try{process.kill(-child.pid,"SIGKILL");}catch(error){if(error.code!=="ESRCH")throw error;}}
   await Promise.race([closed,sleep(5000)]);
 }
 if(child.exitCode===null&&child.signalCode===null)throw Error("Preview did not stop.");
 stopped=true;
}
async function start(args,env,base){
 stopped=false;
 output="";
 child=spawn(process.execPath,args,{env,stdio:["ignore","pipe","pipe"],detached:!windows,windowsHide:true});
 closed=new Promise(ok=>{child.once("close",ok);child.once("error",ok);});
 let launchError;
 child.once("error",error=>{launchError=error;});
 for(const stream of [child.stdout,child.stderr])stream.on("data",chunk=>{output=(output+chunk.toString()).slice(-8000);});
 const deadline=Date.now()+60000;
 let ready=false;
 while(Date.now()<deadline){
   if(launchError||child.exitCode!==null||child.signalCode!==null)throw Error("Preview exited before readiness: "+output);
   try{
     const response=await fetch(base+"/api/health",{signal:AbortSignal.timeout(1000)});
     if(response.ok){const health=await response.json();if(health.app==="FinanceOS"&&health.preview===true){ready=true;break;}}
   }catch{/* Next has not started */}
   await sleep(250);
 }
 assert.ok(ready,"Preview did not become ready: "+output);

}
try{
 await mkdir(original);await mkdir(temp);
 await writeFile(join(original,"sentinel.txt"),"original profile must stay untouched");
 const port=await freePort(),base="http://127.0.0.1:"+port;
 await start([resolve("scripts/preview.mjs"),"--port",String(port)],{
   ...process.env,TMP:temp,TEMP:temp,TMPDIR:temp,FINANCEOS_DATA_DIR:original,FINANCEOS_EXTERNAL_PRICE_FETCH:"on",
 },base);
 const home=await fetch(base+"/",{signal:AbortSignal.timeout(30000)});
 assert.equal(home.status,200);const homeHtml=await home.text();assert.match(homeHtml,/Přehled majetku/);
 assert.match(homeHtml,/<span data-finance-preview=""/);
 const exported=await fetch(base+"/api/export",{signal:AbortSignal.timeout(30000)});
 assert.equal(exported.status,200);
 const data=await exported.json();
 assert.deepEqual(data.transactions,[]);assert.deepEqual(data.connections,[]);
 // Reject these requests before credential validation or provider access.
 for(const path of ["/api/connections","/api/sync","/api/xray/live"]){
   const response=await fetch(base+path,{method:"POST",headers:{"Content-Type":"application/json"},body:"not-json",signal:AbortSignal.timeout(10000)});
   assert.equal(response.status,403,path);
   assert.equal((await response.json()).code,"PREVIEW_PROVIDER_DISABLED",path);
   assert.match(response.headers.get("cache-control")??"",/no-store/);
 }
 // The live public CPI reference is passive on GET and forbidden on POST
 // in actual Preview, including when external price fetching was requested.
 const cpiUrl=base+"/api/reference/czech-annual-cpi";
 const cpiBefore=await fetch(cpiUrl,{signal:AbortSignal.timeout(10000)});
 assert.equal(cpiBefore.status,200);
 assert.match(cpiBefore.headers.get("cache-control")??"",/no-store/);
 const initialCpi=await cpiBefore.json();
 assert.deepEqual(initialCpi,{status:"unavailable",data:null,verifiedAt:null,lastAttempt:null});
 const cpiBlocked=await fetch(cpiUrl,{method:"POST",signal:AbortSignal.timeout(10000)});
 assert.equal(cpiBlocked.status,403);
 assert.match(cpiBlocked.headers.get("cache-control")??"",/no-store/);
 assert.match((await cpiBlocked.json()).error,/Preview/);
 const cpiAfter=await fetch(cpiUrl,{signal:AbortSignal.timeout(10000)});
 assert.equal(cpiAfter.status,200);
 assert.deepEqual(await cpiAfter.json(),initialCpi);
 const connections=await fetch(base+"/connections",{signal:AbortSignal.timeout(30000)});
 assert.equal(connections.status,200);
 const connectionsHtml=await connections.text();
 assert.match(connectionsHtml,/Izolovaný testovací profil/);
 assert.match(connectionsHtml,/<span data-finance-preview=""/);
 const profiles=(await readdir(temp)).filter(name=>name.startsWith("financeos-preview-"));
 assert.equal(profiles.length,1);
 const preview=join(temp,profiles[0]);
 assert.ok((await stat(join(preview,"financeos.sqlite"))).isFile());
 assert.deepEqual(await readdir(original),["sentinel.txt"]);
 assert.equal(await readFile(join(original,"sentinel.txt"),"utf8"),"original profile must stay untouched");
 // Exercise the real restore endpoint only in this isolated test profile.
 const demo=buildPreviewDemo();
 let populated;
 for(let i=0;i<2;i++){
   const restored=await fetch(base+"/api/restore",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(demo),signal:AbortSignal.timeout(30000)});
   assert.equal(restored.status,200,await restored.text());
   const result=await fetch(base+"/api/export",{signal:AbortSignal.timeout(30000)});
   assert.equal(result.status,200);
   const backup=await result.json();
   populated=backup;
   assert.equal(backup.transactions.length,36);
   assert.equal(backup.holdings.length,2);
   assert.equal(backup.accounts.find(a=>a.id===demo.accounts[0].id).total_value_czk,demo.accounts[0].total_value_czk);
   assert.deepEqual(backup.connections,[]);
 }
 assert.deepEqual(await readdir(original),["sentinel.txt"]);
 await stop();
 const checkpoint=await createUpgradeCheckpoint(preview);
 const inspection=await inspectCheckpoint(checkpoint);
 assert.equal(inspection.integrity,"ok");
 assert.equal(inspection.counts.transactions,36);
 assert.equal(inspection.counts.holdings,2);
 assert.equal(inspection.counts.connections,0);
 const rehearsal=await createRecoveryRehearsal(checkpoint);
 assert.equal(rehearsal.sha256,inspection.sha256);
 assert.deepEqual((await inspectCheckpoint(rehearsal.file)).counts,inspection.counts);
 assert.deepEqual(await readdir(rehearsal.directory),["financeos.sqlite"]);
 assert.deepEqual(await readdir(original),["sentinel.txt"]);
 // Retention is intentional: the runner itself must not delete its profile.
 assert.ok((await stat(join(preview,"financeos.sqlite"))).isFile());
 await assert.rejects(fetch(base+"/api/health",{signal:AbortSignal.timeout(2000)}));
 // Boot the same production build directly on the synthetic rehearsal copy.
 const recoveryPort=await freePort(),recoveryBase="http://127.0.0.1:"+recoveryPort;
 await start([resolve("node_modules/next/dist/bin/next"),"start","--hostname","127.0.0.1","--port",String(recoveryPort)],{
   ...process.env,FINANCEOS_DATA_DIR:rehearsal.directory,FINANCEOS_PREVIEW:"1",
   FINANCEOS_EXTERNAL_PRICE_FETCH:"off",NEXT_TELEMETRY_DISABLED:"1",
 },recoveryBase);
 const restoredHome=await fetch(recoveryBase+"/",{signal:AbortSignal.timeout(30000)});
 assert.equal(restoredHome.status,200);
 assert.match(await restoredHome.text(),/<span data-finance-preview=""/);
 const response=await fetch(recoveryBase+"/api/export",{signal:AbortSignal.timeout(30000)});
 assert.equal(response.status,200);
 const recovered=await response.json();
 for(const collection of ["accounts","assets","holdings","transactions","snapshots","assetPrices","krakenTradeLedger","connections"]){
   const rows=backup=>backup[collection].map(row=>JSON.stringify(Object.fromEntries(Object.entries(row).sort(([a],[b])=>a.localeCompare(b))))).sort();
   assert.deepEqual(rows(recovered),rows(populated),"Recovered collection: "+collection);
 }
 assert.equal(recovered.accounts.find(a=>a.id===demo.accounts[0].id).total_value_czk,demo.accounts[0].total_value_czk);
 const blocked=await fetch(recoveryBase+"/api/sync",{method:"POST",headers:{"Content-Type":"application/json"},body:"{}",signal:AbortSignal.timeout(10000)});
 assert.equal(blocked.status,403);
 assert.equal((await blocked.json()).code,"PREVIEW_PROVIDER_DISABLED");
 await stop();
 assert.equal((await inspectCheckpoint(checkpoint)).sha256,inspection.sha256);
 assert.deepEqual(await readdir(original),["sentinel.txt"]);
 assert.equal(await readFile(join(original,"sentinel.txt"),"utf8"),"original profile must stay untouched");
 await assert.rejects(fetch(recoveryBase+"/api/health",{signal:AbortSignal.timeout(2000)}));
 console.log("Preview production smoke: isolated demo import, checkpoint, independent recovered production server, exact financial row parity, original checkpoint unchanged.");
}finally{
 if(child&&!stopped)await stop();
 if(!child||stopped)await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:200});
}
