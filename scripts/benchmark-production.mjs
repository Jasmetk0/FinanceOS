import {validateAiBenchmarkResponse} from "./benchmark-ai-context.mjs";
import {checkLocalSecurity} from "./benchmark-local-security.mjs";
import {checkModelProbe} from "./benchmark-model-probe.mjs";
import {seedFullRestoreEvidence,captureFullBackup,checkFullRestore} from "./benchmark-full-restore.mjs";
import {checkPhantomImport} from "./benchmark-phantom-import.mjs";
import {checkKrakenImport} from "./benchmark-kraken-import.mjs";
import {checkTrading212Import} from "./benchmark-trading212-import.mjs";
import {checkMintosImport} from "./benchmark-mintos-import.mjs";
import {checkInvestownImport} from "./benchmark-investown-import.mjs";
import {seedMixedAccounting,checkMixedAccounting} from "./benchmark-mixed-accounting.mjs";
import { parseBenchmarkArgs } from "./benchmark-args.mjs";
import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile, access } from "node:fs/promises";
import { tmpdir, cpus, platform, release, arch } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "node:net";
import { benchmarkBrowser } from "./benchmark-browser.mjs";
import { performance } from "node:perf_hooks";
import { setTimeout as sleep } from "node:timers/promises";
import { PROFILES, summarizeSamples } from "./benchmark-stats.mjs";
import { seedBenchmarkDatabase, BENCHMARK_FIXTURE_VERSION, BENCHMARK_FIXTURE_METHODOLOGY } from "./benchmark-fixture.mjs";
import { readProcessMemory, summarizeMemorySamples } from "./benchmark-memory.mjs";

const {names,samples,reportPath,asOf,browserDir,workspaceCheck}=parseBenchmarkArgs(process.argv.slice(2));

if(asOf!==null && asOf!==new Date().toISOString().slice(0,10))
  throw Error("Fresh benchmark requires today's UTC date; use no --as-of for fixed stale fixture");
if(browserDir && !asOf)throw Error("Browser benchmark requires fresh fixture");
const calendarIso=asOf===null?null:asOf+"T12:00:00.000Z";
const calendarPreload=fileURLToPath(new URL("./benchmark-fixture-clock.cjs",import.meta.url));
await access(".next/BUILD_ID");
const nextCli=resolve("node_modules/next/dist/bin/next");
await access(nextCli);
const routes=[
  ["/","Přehled majetku"],["/investments","Investice"],["/performance","Výkonnost"],
  ["/history","Historie"],["/transactions","Transakce"],
  ["/accounts/bench-account-0","BENCH ACCOUNT 0"],
  ["/analyst","AI analytik"],["/api/export/ai-context","reportingCurrency"],
];
async function freePort(){
  const socket=createServer();
  await new Promise((ok,fail)=>{socket.once("error",fail);socket.listen(0,"127.0.0.1",ok);});
  const port=socket.address().port;
  await new Promise((ok,fail)=>socket.close(e=>e?fail(e):ok()));
  return port;
}

async function start(dir,fixturePreload=null,modelEnv={}){
  const port=await freePort();
  const base="http://127.0.0.1:"+port;
  const startAt=performance.now();
  const child=spawn(process.execPath,[...(calendarIso?["--require",calendarPreload]:[]),...(fixturePreload?["--require",fixturePreload]:[]),nextCli,"start","--hostname","127.0.0.1","--port",String(port)],{
    env:{...process.env,FINANCEOS_DATA_DIR:dir,FINANCEOS_EXTERNAL_PRICE_FETCH:"off",NEXT_TELEMETRY_DISABLED:"1",FINANCEOS_LOCAL_MODEL_ENABLED:"0",FINANCEOS_LOCAL_MODEL_FINANCIAL_DATA:"0",FINANCEOS_LOCAL_MODEL:"",...modelEnv,...(calendarIso?{FINANCEOS_BENCHMARK_CALENDAR_ISO:calendarIso}:{})},
    stdio:["ignore","pipe","pipe"],windowsHide:true,
  });
  let log="", failure;
  for(const stream of [child.stdout,child.stderr])stream.on("data",chunk=>{log=(log+chunk.toString()).slice(-4000);});
  child.on("error",e=>{failure=e;});
  const stopped=new Promise(ok=>child.once("close",ok));
  async function stop(){
    if(child.exitCode!==null||child.signalCode!==null||failure)return;
    child.kill();
    await Promise.race([stopped,sleep(5000)]);
    if(child.exitCode===null&&child.signalCode===null){child.kill("SIGKILL");await Promise.race([stopped,sleep(5000)]);}
    if(child.exitCode===null&&child.signalCode===null)throw Error("Benchmark server did not stop");
  }
  try{
    while(performance.now()-startAt<60000){
      if(failure||child.exitCode!==null||child.signalCode!==null)throw Error("Benchmark server exited: "+log);
      try{
        const response=await fetch(base+"/api/health",{signal:AbortSignal.timeout(1000)});
        if(response.ok&&(await response.json()).app==="FinanceOS")
          return {base,child,stop,startupMs:performance.now()-startAt};
      }catch{/* retry until ready */}
      await sleep(200);
    }
    throw Error("Benchmark server startup timeout: "+log);
  }catch(error){await stop();throw error;}
}

async function request(base,path,marker){
  const start=performance.now();
  const response=await fetch(base+path,{signal:AbortSignal.timeout(60000),redirect:"error",cache:"no-store"});
  const headersMs=performance.now()-start;
  const bytes=Buffer.from(await response.arrayBuffer());
  const totalMs=performance.now()-start;
  const html=bytes.toString("utf8");
  if(response.status!==200||!html.includes(marker)||html.includes("NEXT_HTTP_ERROR_FALLBACK;500")||
    html.includes("BAILOUT_TO_CLIENT_SIDE_RENDERING")&& !html.includes("<main"))
    throw Error("Unexpected production response "+path+" HTTP "+response.status);
  const aiContext=path==="/api/export/ai-context" ? validateAiBenchmarkResponse(html,response.headers.get("content-type")) : undefined;
  return {headersMs,totalMs,bytes:bytes.length,...(aiContext?{aiContext}:{})};
}

async function profile(name){
  const dir=await mkdtemp(join(tmpdir(),"financeos-bench-"));
  let server;
  try{
    server=await start(dir);
    await request(server.base,"/","Přehled majetku");
    await server.stop();server=undefined;
    const seedStart=performance.now();
    const counts=seedBenchmarkDatabase(join(dir,"financeos.sqlite"),PROFILES[name],asOf);
    const seedMs=performance.now()-seedStart;
    server=await start(dir);
    const result={profile:name,counts,seedMs,startupMs:server.startupMs,firstVisit:{},warm:{},rssBytesAfterRoute:{},memory:{scope:"linux-next-cli-process",startup:await readProcessMemory(server.child.pid),firstVisit:{},warm:{},httpFinal:null,browserFinal:null}};
    const memorySamples=Object.fromEntries(routes.map(([path])=>[path,[]]));
    // First request to each route in one populated process (not isolated cold starts).
    for(const [path,marker] of routes){
      result.firstVisit[path]=await request(server.base,path,marker);
      result.memory.firstVisit[path]=await readProcessMemory(server.child.pid);
    }
    const collected=Object.fromEntries(routes.map(([path])=>[path,[]]));
    for(let i=0;i<samples;i++){
      for(const [path,marker] of routes){
        collected[path].push(await request(server.base,path,marker));
        const observation=await readProcessMemory(server.child.pid);
        memorySamples[path].push(observation);
        result.rssBytesAfterRoute[path]=observation?.rssBytes??null;
      }
    }
    for(const [path,rows] of Object.entries(collected)){
      result.warm[path]={headersMs:summarizeSamples(rows.map(r=>r.headersMs)),
        totalMs:summarizeSamples(rows.map(r=>r.totalMs)),responseBytes:summarizeSamples(rows.map(r=>r.bytes)),raw:rows};
    }
    for(const [path,observations] of Object.entries(memorySamples))
      result.memory.warm[path]={...summarizeMemorySamples(observations),raw:observations};
    result.memory.httpFinal=await readProcessMemory(server.child.pid);
    if(browserDir){
      result.browser=await benchmarkBrowser(server.base,browserDir,workspaceCheck,name,join(dir,"financeos.sqlite"));
      result.memory.browserFinal=await readProcessMemory(server.child.pid);
    }
    return result;
  }finally{
    // Do not remove a database while the server is still using it.
    if(server)await server.stop();
    await rm(dir,{recursive:true,force:true,maxRetries:5,retryDelay:200});
  }
}

async function mixedAccountingScenario(){
 const dir=await mkdtemp(join(tmpdir(),"financeos-bench-mixed-"));
 let server;
 try{
   server=await start(dir);
   await request(server.base,"/","Přehled majetku");
   await server.stop();server=undefined;
   const file=join(dir,"financeos.sqlite");
   seedMixedAccounting(file,asOf);
   server=await start(dir);
   return await checkMixedAccounting(server.base,file,browserDir,asOf);
 }finally{
   if(server)await server.stop();
   await rm(dir,{recursive:true,force:true,maxRetries:5,retryDelay:200});
 }
}
async function investownImportScenario(){
 const dir=await mkdtemp(join(tmpdir(),"financeos-bench-investown-"));
 let server;
 try{
   const preload=fileURLToPath(new URL("./benchmark-investown-fixture.cjs",import.meta.url));
   server=await start(dir,preload);
   await request(server.base,"/","Přehled majetku");
   return await checkInvestownImport(server.base,join(dir,"financeos.sqlite"),browserDir,asOf);
 }finally{
   if(server)await server.stop();
   await rm(dir,{recursive:true,force:true,maxRetries:5,retryDelay:200});
 }
}
async function mintosImportScenario(){
 const dir=await mkdtemp(join(tmpdir(),"financeos-bench-mintos-"));
 let server;
 try{
   server=await start(dir);
   await request(server.base,"/","Přehled majetku");
   return await checkMintosImport(server.base,join(dir,"financeos.sqlite"),browserDir,asOf);
 }finally{
   if(server)await server.stop();
   await rm(dir,{recursive:true,force:true,maxRetries:5,retryDelay:200});
 }
}
async function trading212ImportScenario(){
 const dir=await mkdtemp(join(tmpdir(),"financeos-bench-t212-"));
 let server;
 try{
   await writeFile(join(dir,"fixture-phase"),"malformed");
   const preload=fileURLToPath(new URL("./benchmark-trading212-fixture.cjs",import.meta.url));
   server=await start(dir,preload);
   await request(server.base,"/","Přehled majetku");
   return await checkTrading212Import(server.base,join(dir,"financeos.sqlite"),browserDir,asOf);
 }finally{
   if(server)await server.stop();
   await rm(dir,{recursive:true,force:true,maxRetries:5,retryDelay:200});
 }
}
async function krakenImportScenario(){
 const dir=await mkdtemp(join(tmpdir(),"financeos-bench-kraken-"));
 let server;
 try{
   await writeFile(join(dir,"fixture-phase"),"malformed");
   const preload=fileURLToPath(new URL("./benchmark-kraken-fixture.cjs",import.meta.url));
   server=await start(dir,preload);
   await request(server.base,"/","Přehled majetku");
   return await checkKrakenImport(server.base,join(dir,"financeos.sqlite"),browserDir,asOf);
 }finally{
   if(server)await server.stop();
   await rm(dir,{recursive:true,force:true,maxRetries:5,retryDelay:200});
 }
}
async function phantomImportScenario(){
 const dir=await mkdtemp(join(tmpdir(),"financeos-bench-phantom-"));
 let server;
 try{
   await writeFile(join(dir,"fixture-phase"),"valid");
   const preload=fileURLToPath(new URL("./benchmark-phantom-fixture.cjs",import.meta.url));
   server=await start(dir,preload);
   await request(server.base,"/","Přehled majetku");
   return await checkPhantomImport(server.base,join(dir,"financeos.sqlite"),asOf);
 }finally{
   if(server)await server.stop();
   await rm(dir,{recursive:true,force:true,maxRetries:5,retryDelay:200});
 }
}
async function fullRestoreScenario(){
 const sourceDir=await mkdtemp(join(tmpdir(),"financeos-bench-mixed-backup-"));
 const targetDir=await mkdtemp(join(tmpdir(),"financeos-bench-restore-target-"));
 let server;
 try{
   server=await start(sourceDir);await request(server.base,"/","Přehled majetku");
   await server.stop();server=undefined;
   const sourceFile=join(sourceDir,"financeos.sqlite");
   seedMixedAccounting(sourceFile,asOf);
   seedFullRestoreEvidence(sourceFile,asOf);
   server=await start(sourceDir);await request(server.base,"/","Přehled majetku");
   const original=await captureFullBackup(server.base,sourceFile,asOf);
   await server.stop();server=undefined;
   server=await start(targetDir);await request(server.base,"/","Přehled majetku");
   const security=await checkLocalSecurity(server.base);
   const restore=await checkFullRestore(server.base,join(targetDir,"financeos.sqlite"),original,browserDir,asOf);
   return {...restore,security};
 }finally{
   if(server)await server.stop();
   for(const dir of [sourceDir,targetDir])await rm(dir,{recursive:true,force:true,maxRetries:5,retryDelay:200});
 }
}
async function modelProbeScenario(){
 const dir=await mkdtemp(join(tmpdir(),"financeos-bench-model-"));
 try{return await checkModelProbe(start,dir,asOf,browserDir);}
 finally{await rm(dir,{recursive:true,force:true,maxRetries:5,retryDelay:200});}
}
const report={schemaVersion:10,fixtureVersion:BENCHMARK_FIXTURE_VERSION,fixtureMethodology:BENCHMARK_FIXTURE_METHODOLOGY,fixtureAsOf:asOf,fixtureCalendarIso:calendarIso,browserEnabled:Boolean(browserDir),commit:process.env.GITHUB_SHA||null,
  node:process.version,platform:platform(),release:release(),arch:arch(),
  cpu:cpus()[0]?.model||null,logicalCpus:cpus().length,samples,profiles:[]};
for(const name of names)report.profiles.push(await profile(name));
if(workspaceCheck){report.mixedAccounting=await mixedAccountingScenario();report.investownImport=await investownImportScenario();report.mintosImport=await mintosImportScenario();report.trading212Import=await trading212ImportScenario();report.krakenImport=await krakenImportScenario();report.phantomImport=await phantomImportScenario();report.fullRestore=await fullRestoreScenario();report.modelProbe=await modelProbeScenario();}
const json=JSON.stringify(report,null,2)+"\n";
if(reportPath)await writeFile(reportPath,json,{flag:"wx"});
console.log(json);
