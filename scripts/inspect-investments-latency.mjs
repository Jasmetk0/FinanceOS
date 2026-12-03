import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {mkdtemp,rm,access,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import {createServer} from "node:net";
import {performance} from "node:perf_hooks";
import {setTimeout as sleep} from "node:timers/promises";
import {seedBenchmarkDatabase} from "./benchmark-fixture.mjs";
import {PROFILES,summarizeSamples} from "./benchmark-stats.mjs";
import {readProcessMemory,summarizeMemorySamples} from "./benchmark-memory.mjs";

const [baselineDir,candidateDir,reportPath]=process.argv.slice(2);
if(process.argv.length!==5||!baselineDir||!candidateDir||!reportPath)throw Error("Usage: node scripts/inspect-investments-latency.mjs BASELINE_BUILD CANDIDATE_BUILD REPORT");
const builds={baseline:resolve(baselineDir),candidate:resolve(candidateDir)};
assert.notEqual(builds.baseline,builds.candidate);
const repetitions=3,warmReads=5,asOf="2026-01-01";
const route="/investments";
async function freePort(){
 const socket=createServer();
 await new Promise((ok,fail)=>{socket.once("error",fail);socket.listen(0,"127.0.0.1",ok);});
 const port=socket.address().port;
 await new Promise((ok,fail)=>socket.close(e=>e?fail(e):ok()));
 return port;
}
async function start(build,dir){
 const next=join(build,"node_modules/next/dist/bin/next");
 await access(next);await access(join(build,".next/BUILD_ID"));
 const port=await freePort(),base="http://127.0.0.1:"+port,started=performance.now();
 const child=spawn(process.execPath,[next,"start","--hostname","127.0.0.1","--port",String(port)],{
  cwd:build,env:{...process.env,FINANCEOS_DATA_DIR:dir,FINANCEOS_EXTERNAL_PRICE_FETCH:"off",FINANCEOS_PREVIEW:"0",NEXT_TELEMETRY_DISABLED:"1",FINANCEOS_LOCAL_MODEL_ENABLED:"0",FINANCEOS_LOCAL_MODEL_FINANCIAL_DATA:"0",FINANCEOS_LOCAL_MODEL:""},
  stdio:["ignore","ignore","ignore"],windowsHide:true
 });
 let failure=false,closed=false;
 child.on("error",()=>{failure=true;});
 const stopped=new Promise(ok=>child.once("close",()=>{closed=true;ok();}));
 async function stop(){
  if(!closed&&!failure){child.kill();await Promise.race([stopped,sleep(5000)]);}
  if(!closed&&!failure){child.kill("SIGKILL");await Promise.race([stopped,sleep(5000)]);}
  if(!closed&&!failure)throw Error("Isolated server did not stop");
 }
 try{
  while(performance.now()-started<60000){
   if(failure||closed)throw Error("Isolated server exited");
   try{
    const response=await fetch(base+"/api/health",{signal:AbortSignal.timeout(1000),redirect:"error",cache:"no-store"});
    if(response.ok&&(await response.json()).app==="FinanceOS")return {base,child,stop,startupMs:performance.now()-started};
   }catch{/* retry until ready */}
   await sleep(200);
  }
  throw Error("Isolated server startup timeout");
 }catch(error){await stop();throw error;}
}
async function visit(server,path,markers){
 const started=performance.now();
 const response=await fetch(server.base+path,{signal:AbortSignal.timeout(60000),redirect:"error",cache:"no-store"});
 const headersMs=performance.now()-started;
 const bytes=Buffer.from(await response.arrayBuffer()),totalMs=performance.now()-started;
 const html=bytes.toString("utf8");
 assert.equal(response.status,200);
 assert.ok(markers.every(m=>html.includes(m))&&!html.includes("NEXT_HTTP_ERROR_FALLBACK;500"),"Missing route evidence");
 return {headersMs,totalMs,bytes:bytes.length,memory:await readProcessMemory(server.child.pid)};
}
async function run(build,profile){
 const dir=await mkdtemp(join(tmpdir(),"financeos-investments-bench-"));
 let server;
 try{
  server=await start(build,dir);
  await visit(server,"/",["Přehled majetku"]);
  await server.stop();server=undefined;
  const counts=seedBenchmarkDatabase(join(dir,"financeos.sqlite"),profile,asOf);
  // No dashboard or other page request in this populated process.
  server=await start(build,dir);
  const startupMemory=await readProcessMemory(server.child.pid);
  const markers=["Investice","Aktuální pozice","BENCH0","Korunové rozpočty"];
  const first=await visit(server,route,markers);
  const warm=[];
  for(let i=0;i<warmReads;i++)warm.push(await visit(server,route,markers));
  return {counts,startupMs:server.startupMs,startupMemory,first,warm};
 }finally{
  if(server)await server.stop();
  await rm(dir,{recursive:true,force:true,maxRetries:5,retryDelay:200});
 }
}
function summary(runs){
 const warm=runs.flatMap(r=>r.warm);
 return {startupMs:summarizeSamples(runs.map(r=>r.startupMs)),
  first:{headersMs:summarizeSamples(runs.map(r=>r.first.headersMs)),totalMs:summarizeSamples(runs.map(r=>r.first.totalMs)),responseBytes:summarizeSamples(runs.map(r=>r.first.bytes)),memory:summarizeMemorySamples(runs.map(r=>r.first.memory))},
  warm:{headersMs:summarizeSamples(warm.map(r=>r.headersMs)),totalMs:summarizeSamples(warm.map(r=>r.totalMs)),responseBytes:summarizeSamples(warm.map(r=>r.bytes)),memory:summarizeMemorySamples(warm.map(r=>r.memory))},
  raw:runs};
}
const profiles=[];
for(const [name,profile] of Object.entries(PROFILES)){
 const result={baseline:[],candidate:[]};
 const orders=[];
 for(let i=0;i<repetitions;i++){
  const order=(i+(name==="large"?1:0))%2?["candidate","baseline"]:["baseline","candidate"];
  orders.push(order);
  for(const mode of order)result[mode].push(await run(builds[mode],profile));
  assert.deepEqual(result.baseline[i].counts,result.candidate[i].counts);
  assert.deepEqual(result.baseline[i].counts,result.baseline[0].counts);
 }
 profiles.push({name,counts:result.baseline[0].counts,orders,baseline:summary(result.baseline),candidate:summary(result.candidate)});
}
const report={schemaVersion:1,scope:"isolated populated Next process; first page after health readiness, not OS cold cache; warm repeats clustered by process; Linux CLI process RSS only; no browser timing or exact rendered-value parity",node:process.version,platform:process.platform,baselineRevision:process.env.BASELINE_REVISION??null,candidateRevision:process.env.GITHUB_SHA??null,asOf,repetitions,warmReads,profiles};
const json=JSON.stringify(report,null,2)+"\n";
await writeFile(resolve(reportPath),json,{flag:"wx"});
console.log(json);
