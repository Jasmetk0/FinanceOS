// Stable production smoke test on an isolated synthetic data directory.
// This is NOT a desktop installer/update/migration rehearsal.
import assert from "node:assert/strict";
import {spawn,spawnSync} from "node:child_process";
import {createServer} from "node:net";
import {mkdtemp,rm,stat} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import {setTimeout as sleep} from "node:timers/promises";
import {buildPreviewDemo} from "./preview-demo-fixture.mjs";

assert.equal(process.env.GITHUB_ACTIONS,"true","Run in isolated GitHub Actions only");
const root=await mkdtemp(join(tmpdir(),"financeos-stable-smoke-"));
const windows=process.platform==="win32";
let child,closed,output="";
async function freePort(){
 const s=createServer();
 await new Promise((ok,fail)=>{s.once("error",fail);s.listen(0,"127.0.0.1",ok);});
 const port=s.address().port;
 await new Promise((ok,fail)=>s.close(e=>e?fail(e):ok()));
 assert.notEqual(port,3000);
 return port;
}
async function stop(){
 if(!child)return;
 if(child.exitCode===null&&child.signalCode===null){
   if(windows){
     const result=spawnSync("taskkill.exe",["/PID",String(child.pid),"/T","/F"],{windowsHide:true,timeout:10000});
     if(result.status!==0&&child.exitCode===null)throw Error("Could not stop owned Stable server.");
   }else try{process.kill(-child.pid,"SIGTERM");}catch(e){if(e.code!=="ESRCH")throw e;}
 }
 await Promise.race([closed,sleep(10000)]);
 if(child.exitCode===null&&child.signalCode===null&&!windows){
   try{process.kill(-child.pid,"SIGKILL");}catch(e){if(e.code!=="ESRCH")throw e;}
   await Promise.race([closed,sleep(5000)]);
 }
 assert.ok(child.exitCode!==null||child.signalCode!==null,"Owned server must stop before cleanup");
}
try{
 const port=await freePort(),base="http://127.0.0.1:"+port;
 child=spawn(process.execPath,[resolve("node_modules/next/dist/bin/next"),"start","--hostname","127.0.0.1","--port",String(port)],{
   env:{...process.env,FINANCEOS_DATA_DIR:root,FINANCEOS_PREVIEW:"0",FINANCEOS_EXTERNAL_PRICE_FETCH:"off",FINANCEOS_LOCAL_MODEL_ENABLED:"0",FINANCEOS_LOCAL_MODEL_FINANCIAL_DATA:"0",FINANCEOS_LOCAL_MODEL:"",NEXT_TELEMETRY_DISABLED:"1"},
   stdio:["ignore","pipe","pipe"],detached:!windows,windowsHide:true,
 });
 let failure;
 closed=new Promise(ok=>{child.once("close",ok);child.once("error",e=>{failure=e;ok();});});
 for(const stream of [child.stdout,child.stderr])stream.on("data",chunk=>{output=(output+chunk.toString()).slice(-4000);});
 const deadline=Date.now()+60000;
 let ready=false;
 while(Date.now()<deadline){
   if(failure||child.exitCode!==null||child.signalCode!==null)throw Error("Stable exited: "+output);
   try{
     const r=await fetch(base+"/api/health",{signal:AbortSignal.timeout(1000)});
     if(r.ok){const h=await r.json();if(h.app==="FinanceOS"&&h.preview===false){ready=true;break;}}
   }catch{/* retry until ready */}
   await sleep(250);
 }
 assert.ok(ready,"Stable not ready: "+output);
 const home=await fetch(base+"/",{signal:AbortSignal.timeout(30000)});
 assert.equal(home.status,200);
 const html=await home.text();
 assert.match(html,/Přehled majetku/);
 assert.doesNotMatch(html,/<span data-finance-preview=""/);
 const exportData=async()=>{
   const r=await fetch(base+"/api/export",{signal:AbortSignal.timeout(30000)});
   assert.equal(r.status,200);return r.json();
 };
 const before=await exportData();
 assert.deepEqual(before.transactions,[]);assert.deepEqual(before.connections,[]);
 const denied=await fetch(base+"/api/restore",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(buildPreviewDemo()),signal:AbortSignal.timeout(30000)});
 assert.equal(denied.status,403);
 assert.equal((await denied.json()).code,"PREVIEW_DEMO_RESTORE_DISABLED");
 const after=await exportData();
 for(const key of ["accounts","transactions","holdings","assets","snapshots","assetPrices","connections","krakenTradeLedger"])assert.deepEqual(after[key],before[key],key);
 assert.ok((await stat(join(root,"financeos.sqlite"))).isFile());
 await stop();
 await assert.rejects(fetch(base+"/api/health",{signal:AbortSignal.timeout(2000)}));
 console.log("Stable production smoke: isolated real server, Preview demo rejected, financial collections unchanged, owned server stopped.");
}finally{
 await stop();
 await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:200});
}
