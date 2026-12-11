import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {mkdtemp,rm,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import {createServer} from "node:net";
import {pathToFileURL} from "node:url";
import {setTimeout as sleep} from "node:timers/promises";
import {checkPlanRestoreFreshness,planStorageKeys,planStorageValues} from "./benchmark-plan-restore-freshness.mjs";

const [browserDir,mode,reportPath]=process.argv.slice(2);
assert.ok(browserDir&&["baseline","race-baseline","candidate"].includes(mode)&&reportPath,"Expected browser directory, mode, and report path");
const {chromium}=await import(pathToFileURL(resolve(browserDir,"node_modules/playwright/index.mjs")).href);
const dir=await mkdtemp(join(tmpdir(),"financeos-plan-restore-"));
const socket=createServer();
await new Promise((ok,fail)=>{socket.once("error",fail);socket.listen(0,"127.0.0.1",ok);});
const port=socket.address().port;
await new Promise((ok,fail)=>socket.close(error=>error?fail(error):ok()));
const base="http://127.0.0.1:"+port;
const child=spawn(process.execPath,[resolve("node_modules/next/dist/bin/next"),"start","--hostname","127.0.0.1","--port",String(port)],{
  env:{...process.env,FINANCEOS_DATA_DIR:dir,FINANCEOS_EXTERNAL_PRICE_FETCH:"off",NEXT_TELEMETRY_DISABLED:"1",
    FINANCEOS_LOCAL_MODEL_ENABLED:"0",FINANCEOS_LOCAL_MODEL_FINANCIAL_DATA:"0",FINANCEOS_LOCAL_MODEL:""},
  stdio:["ignore","pipe","pipe"],
});
let log="",browser;
for(const stream of [child.stdout,child.stderr])stream.on("data",chunk=>{log=(log+chunk.toString()).slice(-8000);});
const stopped=new Promise(ok=>child.once("close",ok));
async function request(path,body){
  const response=await fetch(base+path,{cache:"no-store",signal:AbortSignal.timeout(60000),
    ...(body===undefined?{}:{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)})});
  const payload=await response.json();
  assert.equal(response.status,200,JSON.stringify(payload));
  return payload;
}
try{
  const until=Date.now()+60000;
  while(true){
    assert.equal(child.exitCode,null,"Server exited: "+log);
    try{
      const response=await fetch(base+"/api/health",{signal:AbortSignal.timeout(1000)});
      if(response.ok&&(await response.json()).app==="FinanceOS")break;
    }catch{}
    if(Date.now()>until)throw Error("Server startup timeout: "+log);
    await sleep(200);
  }
  console.log("Server ready",mode);
  const sample={version:1,
    dca:[{assetId:"restore-test",label:"Restore test",start:"2027-01-01",frequency:"daily",amountCzk:101}],
    weights:[{assetId:"restore-test",label:"Restore test",maxWeightPct:5}],
    budgets:[{assetId:"restore-test",label:"Restore test",kind:"purchases",capCzk:25000}],
    lookthrough:[{key:"stock|isin:US5949181045",label:"MSFT",maxWeightPct:5}],
    sectors:[{sector:"Information Technology",label:"Information Technology",maxWeightPct:30}],
    locations:[{location:"United States",label:"United States",maxWeightPct:60}],
    fire:{version:1,records:[{id:"restore-fire",name:"Original FIRE",inputs:{currentAge:30,years:50,retirementAfterYears:20,
      initialCzk:10000,monthlyContributionCzk:1000,annualContributionIncreasePct:2,expectedAnnualReturnPct:7,
      annualVolatilityPct:20,annualInflationPct:2,retirementIncomeMonthlyRealCzk:10000,goalWithdrawalRatePct:4,trials:100,seed:42}}]},
    savingsGoals:{version:1,records:[{id:"restore-goal",name:"Original goal",deadline:"2090-01-01",targetCzk:100000,reservedCzk:20000,monthlyCzk:500}]},
  };
  const expected=structuredClone(sample);
  expected.dca[0].amountCzk=251;
  for(const field of ["weights","lookthrough","sectors","locations"])expected[field][0].maxWeightPct+=1;
  expected.budgets[0].capCzk=30000;
  expected.fire.records[0].name="Restored FIRE";
  expected.savingsGoals.records[0].name="Restored goal";
  const previous=await request("/api/investment-plan-backup",{expectedRevision:null,snapshot:sample});
  assert.deepEqual(previous.snapshot,sample);
  const exported={version:2,planSettings:[{key:"investment_plan_snapshot_v1",value:JSON.stringify(expected),updated_at:"2020-01-01T00:00:00.000Z"}]};
  console.log("Initial SQLite snapshot saved");
  browser=await chromium.launch({headless:true});
  const context=await browser.newContext({viewport:{width:1600,height:1000}});
  const page=await context.newPage();
  const pageErrors=[];
  page.on("pageerror",error=>pageErrors.push(error.message));
  page.setDefaultTimeout(15000);
  page.on("request",request=>{if(/\/settings|\/api\/investment-plan-backup|\/api\/restore/.test(new URL(request.url()).pathname))console.log("Request",request.method(),new URL(request.url()).pathname);});
  page.on("response",response=>{if(/\/settings|\/api\/investment-plan-backup|\/api\/restore/.test(new URL(response.url()).pathname))console.log("Response",response.status(),new URL(response.url()).pathname);});
  page.on("requestfailed",request=>console.log("Request failed",new URL(request.url()).pathname,request.failure()?.errorText));
  await page.goto(base+"/settings",{waitUntil:"load"});
  await page.evaluate(({keys,values})=>keys.forEach((key,i)=>localStorage.setItem(key,JSON.stringify(values[i]))),
    {keys:planStorageKeys,values:planStorageValues(sample)});
  await page.reload({waitUntil:"load"});
  console.log("Browser mounted with original plans");
  let result,scenarioTimer;
  try{
    result=await Promise.race([checkPlanRestoreFreshness(page,base,exported,previous,expected),new Promise((_,reject)=>{scenarioTimer=setTimeout(()=>reject(Error("Mounted plan restore scenario exceeded 90 seconds")),90000);})]);
    assert.equal(mode,"candidate","Unfixed baseline unexpectedly passed the regression");
  }catch(error){
    const stale=mode==="baseline"&&error.code==="ERR_ASSERTION"&&error.message.includes("A changed revision must be reviewed before destructive confirmation");
    const race=mode==="race-baseline"&&error.code==="ERR_ASSERTION"&&error.message.includes("An abandoned restore must not confirm after a new autosave session starts");
    if(!stale&&!race)throw error;
    let remote=await request("/api/investment-plan-backup");
    if(race){
      const until=Date.now()+5000;
      while(remote.snapshot.dca[0].amountCzk!==sample.dca[0].amountCzk&&Date.now()<until){await sleep(100);remote=await request("/api/investment-plan-backup");}
    }
    const local=await page.evaluate(keys=>keys.map(key=>JSON.parse(localStorage.getItem(key))),planStorageKeys);
    assert.deepEqual(remote.snapshot,stale?expected:sample);
    assert.deepEqual(local,planStorageValues(sample),"The old callback restored its cached snapshot");
    assert.notDeepEqual(local,planStorageValues(expected));
    result={negativeControlReproduced:true,mountedFullRestore:true,...(stale?{databaseHasNewCopy:true,browserRestoredStaleCopy:true}:{abandonedRestoreConfirmed:true,newAutosaveOverwritten:true}),
      databaseDca:remote.snapshot.dca[0].amountCzk,browserDca:local[0][0].amountCzk,expectedAssertion:error.message};
  }finally{clearTimeout(scenarioTimer);}
  assert.deepEqual(pageErrors,[],"No uncaught browser errors");
  const report={mode,testedRevision:process.env.TESTED_REVISION,node:process.version,result};
  await writeFile(reportPath,JSON.stringify(report,null,2)+"\n");
  console.log(JSON.stringify(report,null,2));
}catch(error){console.error(log);throw error;}
finally{
  if(browser)await browser.close();
  if(child.exitCode===null&&child.signalCode===null){child.kill();await Promise.race([stopped,sleep(5000)]);}
  if(child.exitCode===null&&child.signalCode===null){child.kill("SIGKILL");await Promise.race([stopped,sleep(5000)]);}
  await rm(dir,{recursive:true,force:true,maxRetries:5,retryDelay:200});
}
