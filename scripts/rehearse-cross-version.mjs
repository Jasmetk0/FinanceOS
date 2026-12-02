// Cross-version database migration of synthetic records only, in hosted CI.
// No desktop installer, DPAPI credential migration, or downgrade is implied.
import assert from "node:assert/strict";
import {spawn,spawnSync,execFileSync} from "node:child_process";
import {createServer} from "node:net";
import {createHash} from "node:crypto";
import {DatabaseSync} from "node:sqlite";
import {mkdtemp, mkdir, rm, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import {setTimeout as sleep} from "node:timers/promises";
import {seedBenchmarkDatabase} from "./benchmark-fixture.mjs";
import {createUpgradeCheckpoint} from "./upgrade-checkpoint.mjs";
import {inspectCheckpoint} from "./inspect-checkpoint.mjs";
import {createRecoveryRehearsal} from "./recovery-rehearsal.mjs";

assert.equal(process.env.GITHUB_ACTIONS,"true");
assert.equal(process.env.CI,"true");
const [baselineArg,baselineSha,candidateSha]=process.argv.slice(2);
assert.equal(process.argv.length,5);
const baseline=resolve(baselineArg),candidate=process.cwd();
const git=(cwd,...args)=>execFileSync("git",args,{cwd,encoding:"utf8"}).trim();
for(const [cwd,sha] of [[baseline,baselineSha],[candidate,candidateSha]]){
 assert.match(sha,/^[0-9a-f]{40}$/);assert.equal(git(cwd,"rev-parse","HEAD"),sha);
}
assert.notEqual(baseline,candidate);
const report={schema:"financeos-cross-version-synthetic-v1",baselineSha,candidateSha,candidateTree:git(candidate,"rev-parse","HEAD^{tree}"),checks:[],success:false};
const root=await mkdtemp(join(tmpdir(),"financeos-cross-version-"));
const data=join(root,"profile"),file=join(data,"financeos.sqlite");
const windows=process.platform==="win32";
let child=null,closed,output="";
async function freePort(){
 const s=createServer();
 await new Promise((ok,fail)=>{s.once("error",fail);s.listen(0,"127.0.0.1",ok);});
 const port=s.address().port;
 await new Promise((ok,fail)=>s.close(e=>e?fail(e):ok()));
 assert.notEqual(port,3000);return port;
}
async function stop(){
 if(!child)return;
 if(child.exitCode===null&&child.signalCode===null){
  if(windows){
   const result=spawnSync("taskkill.exe",["/PID",String(child.pid),"/T","/F"],{windowsHide:true,timeout:10000});
   if(result.status!==0&&child.exitCode===null)throw Error("Could not stop owned process");
  }else try{process.kill(-child.pid,"SIGTERM");}catch(e){if(e.code!=="ESRCH")throw e;}
 }
 await Promise.race([closed,sleep(10000)]);
 if(child.exitCode===null&&child.signalCode===null&&!windows){
  try{process.kill(-child.pid,"SIGKILL");}catch(e){if(e.code!=="ESRCH")throw e;}
  await Promise.race([closed,sleep(5000)]);
 }
 assert.ok(child.exitCode!==null||child.signalCode!==null,"Owned process did not stop");
 child=null;
}
async function start(cwd,dir){
 assert.equal(child,null);output="";
 const port=await freePort(),base="http://127.0.0.1:"+port;
 child=spawn(process.execPath,[join(cwd,"node_modules/next/dist/bin/next"),"start","--hostname","127.0.0.1","--port",String(port)],{
  cwd,env:{...process.env,FINANCEOS_DATA_DIR:dir,FINANCEOS_PREVIEW:"0",FINANCEOS_EXTERNAL_PRICE_FETCH:"off",FINANCEOS_LOCAL_MODEL_ENABLED:"0",FINANCEOS_LOCAL_MODEL_FINANCIAL_DATA:"0",FINANCEOS_LOCAL_MODEL:"",NEXT_TELEMETRY_DISABLED:"1"},
  stdio:["ignore","pipe","pipe"],detached:!windows,windowsHide:true,
 });
 let failure;
 closed=new Promise(ok=>{child.once("close",ok);child.once("error",e=>{failure=e;ok();});});
 for(const stream of [child.stdout,child.stderr])stream.on("data",chunk=>{output=(output+chunk.toString()).slice(-4000);});
 const deadline=Date.now()+60000;
 while(Date.now()<deadline){
  if(failure||child.exitCode!==null||child.signalCode!==null)throw Error("Synthetic server exited: "+output);
  try{
   const r=await fetch(base+"/api/health",{signal:AbortSignal.timeout(1000)});
   if(r.ok&&(await r.json()).app==="FinanceOS")return base;
  }catch{/* retry */}
  await sleep(250);
 }
 throw Error("Synthetic server not ready");
}
async function inspectRoutes(base,seeded){
 for(const [path,marker] of [["/","Přehled majetku"],["/investments","Investice"],["/history","Historie"],["/transactions","Transakce"],["/api/export","transactions"]]){
  const r=await fetch(base+path,{signal:AbortSignal.timeout(60000)});
  assert.equal(r.status,200,path);
  const html=await r.text();
  assert.ok(html.includes(marker),path);
  assert.ok(!html.includes("NEXT_HTTP_ERROR_FALLBACK;500"),path);
  if(seeded&&path==="/api/export"){
   const data=JSON.parse(html);
   assert.equal(data.transactions.filter(t=>String(t.id).startsWith("bench-")).length,2000);
   assert.equal(data.holdings.filter(t=>String(t.id).startsWith("bench-")).length,20);
   assert.deepEqual(data.connections,[]);
  }
 }
}
const columns={
 accounts:"id,provider,external_id,name,type,currency,total_value,invested_value,cash_value,total_value_czk,invested_value_czk,cash_value_czk,realized_pnl,unrealized_pnl,realized_pnl_czk,unrealized_pnl_czk",
 assets:"id,provider,external_id,symbol,name,asset_class,currency,listing_symbol",
 holdings:"id,account_id,asset_id,quantity,average_price,current_price,currency,market_value,market_value_czk,unrealized_pnl,unrealized_pnl_czk",
 transactions:"id,provider,account_id,external_id,kind,occurred_at,currency,amount,amount_czk,asset_id,quantity,price,fee,category,flow_scope,note",
 snapshots:"account_id,recorded_at,total_value_czk,cash_value_czk,invested_value_czk,source,quality",
 asset_prices:"asset_id,price_date,close,currency,close_czk,source",
};
function inspect(path){
 const db=new DatabaseSync(path,{readOnly:true});
 try{
  assert.deepEqual(db.prepare("PRAGMA integrity_check").all().map(r=>r.integrity_check),["ok"]);
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(),[]);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM connections").get().n,0);
  const rows={};
  for(const [table,list] of Object.entries(columns)){
   const order=table==="snapshots"?"account_id,recorded_at":table==="asset_prices"?"asset_id,price_date":"id";
   rows[table]=db.prepare("SELECT "+list+" FROM "+table+" ORDER BY "+order).all();
  }
  return rows;
 }finally{db.close();}
}
function verify(expected,actual,stage){
 const evidence={stage,tables:{}};
 for(const [table,rows] of Object.entries(expected)){
  const next=actual[table];
  const hash=v=>createHash("sha256").update(JSON.stringify(v)).digest("hex");
  const a=hash(rows),b=hash(next);
  evidence.tables[table]={rows:rows.length,sha256:a,match:a===b};
  assert.equal(next.length,rows.length,stage+" "+table+" row count");
  assert.equal(b,a,stage+" "+table+" financial projection changed");
 }
 report.checks.push(evidence);
}
try{
 await mkdir(data);
 let base=await start(baseline,data);await inspectRoutes(base,false);await stop();
 report.fixture=seedBenchmarkDatabase(file,{accounts:4,assets:20,transactions:2000,days:730},new Date().toISOString().slice(0,10));
 // Let the old version perform its own normal startup repairs before pinning the oracle.
 base=await start(baseline,data);await inspectRoutes(base,true);await stop();
 const original=inspect(file);
 const checkpoint=await createUpgradeCheckpoint(data,{previous:baselineSha,target:candidateSha});
 assert.ok(checkpoint);
 const verified=await inspectCheckpoint(checkpoint);
 assert.equal(verified.manifest.previousBuiltRevision,baselineSha);
 assert.equal(verified.manifest.requestedRevision,candidateSha);
 report.checkpoint={sha256:verified.sha256,counts:verified.counts};
 verify(original,inspect(checkpoint),"standalone pre-upgrade checkpoint");
 base=await start(candidate,data);await inspectRoutes(base,true);await stop();
 verify(original,inspect(file),"candidate first startup");
 base=await start(candidate,data);await inspectRoutes(base,true);await stop();
 verify(original,inspect(file),"candidate second startup");
 const recovery=await createRecoveryRehearsal(checkpoint);
 assert.equal(recovery.sha256,verified.sha256);
 // Boot old version only on a fresh copy of the pre-upgrade checkpoint.
 base=await start(baseline,recovery.directory);await inspectRoutes(base,true);await stop();
 verify(original,inspect(recovery.file),"old version on separate pre-upgrade recovery copy");
 assert.equal((await inspectCheckpoint(checkpoint)).sha256,verified.sha256);
 verify(original,inspect(file),"upgraded profile unchanged by recovery");
 report.success=true;
 console.log(JSON.stringify(report,null,2));
}catch(e){report.error=String(e?.message??e).slice(0,1500);throw e;}
finally{
 await writeFile("cross-version-rehearsal-report.json",JSON.stringify(report,null,2)+"\n");
 await stop();
 await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:200});
}
