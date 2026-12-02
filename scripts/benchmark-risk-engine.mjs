import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {writeFileSync,readFileSync} from "node:fs";
import {resolve,join} from "node:path";
import {pathToFileURL} from "node:url";
import {cpus} from "node:os";
import {performance} from "node:perf_hooks";

const args=process.argv.slice(2);
const digest=value=>createHash("sha256").update(JSON.stringify(value)).digest("hex");
function median(a){
 const b=[...a].sort((x,y)=>x-y),i=Math.floor(b.length/2);
 return b.length%2?b[i]:(b[i-1]+b[i])/2;
}
if(args[0]==="--compare"){
 if(args.length!==3)throw Error("Usage: --compare baseline.json candidate.json");
 const [a,b]=args.slice(1).map(path=>JSON.parse(readFileSync(path,"utf8")));
 for(const key of ["version","node","platform","arch","cpu","logicalCpus","samples","fixtureHash"])
   assert.equal(a[key],b[key],"Incompatible benchmark: "+key);
 assert.deepEqual(a.profiles.map(p=>p.name),b.profiles.map(p=>p.name));
 console.log("# Retirement risk engine A/B");
 console.log("\nBaseline: "+a.commit+" · Candidate: "+b.commit);
 console.log("\nSame runner, sequential runs; direct CPU engine only, no browser/worker overhead. Negative latency change is faster. Exact digests are required. RSS delta is not peak memory.\n");
 for(let i=0;i<a.profiles.length;i++){
   const x=a.profiles[i],y=b.profiles[i];
   assert.deepEqual(x.input,y.input);
   assert.deepEqual(x.jobs.map(j=>j.kind),y.jobs.map(j=>j.kind));
   console.log("## "+x.name+" · "+x.input.trials+" paths × "+x.input.years+" years\n");
   console.log("| Mode | Baseline median ms | Candidate median ms | Δ | Candidate CPU ms | Output parity |");
   console.log("|---|---:|---:|---:|---:|---|");
   for(let j=0;j<x.jobs.length;j++){
     const old=x.jobs[j],next=y.jobs[j];
     assert.equal(old.digest,next.digest,"Output changed: "+x.name+"/"+old.kind);
     assert.ok(old.wallMedianMs>0&&next.wallMedianMs>0);
     console.log("| "+[old.kind,old.wallMedianMs.toFixed(2),next.wallMedianMs.toFixed(2),((next.wallMedianMs/old.wallMedianMs-1)*100).toFixed(1)+"%",next.cpuMedianMs.toFixed(2),"exact"].join(" | ")+" |");
   }
   console.log("");
 }
 process.exit(0);
}
const opts={root:".",report:"risk-benchmark.json",samples:3};
for(let i=0;i<args.length;i+=2){
 const k=args[i],v=args[i+1];
 if(v===undefined)throw Error("Missing argument "+k);
 if(k==="--engine-root")opts.root=v;
 else if(k==="--report")opts.report=v;
 else if(k==="--samples")opts.samples=Number(v);
 else throw Error("Unknown argument "+k);
}
assert.ok(Number.isInteger(opts.samples)&&opts.samples>=2&&opts.samples<=7);
const load=path=>import(pathToFileURL(join(resolve(opts.root),path)).href);
const risk=await load("lib/simulator/risk.ts"),scenario=await load("lib/simulator/fire-scenario-comparison.ts");
// All monetary values and returns below are synthetic benchmark inputs.
const standard={currentAge:25,years:60,retirementAfterYears:25,initialCzk:500000,monthlyContributionCzk:8000,annualContributionIncreasePct:2,expectedAnnualReturnPct:7,annualVolatilityPct:20,annualInflationPct:2.5,retirementIncomeMonthlyRealCzk:25000,goalWithdrawalRatePct:4,trials:2000,seed:123456};
const heavy={...standard,years:100,retirementAfterYears:40,trials:10000};
const assets=[{id:"A",weightPct:60,expectedAnnualReturnPct:7,annualVolatilityPct:18},{id:"B",weightPct:30,expectedAnnualReturnPct:9,annualVolatilityPct:30},{id:"C",weightPct:10,expectedAnnualReturnPct:2,annualVolatilityPct:3}];
const correlated={assets,correlation:[[1,.65,.1],[.65,1,.05],[.1,.05,1]]};
const end=i=>new Date(Date.UTC(2015,i+1,0)).toISOString().slice(0,10);
const sample=Array.from({length:120},(_,i)=>({start:end(i),end:end(i+1),gross:[Math.exp(.006+.05*Math.sin(i)),Math.exp(.009+.075*Math.sin(i+.4)),Math.exp(.002+.006*Math.cos(i))]}));
const strategy={annualBalanceRatePct:4,floorRealCzk:15000,ceilingRealCzk:40000};
const events=[{startMonth:120,durationMonths:6,lossPct:30},{startMonth:310,durationMonths:12,lossPct:40}];
const fixtures=[{name:"standard",input:standard},{name:"max",input:heavy}];
const report={version:1,commit:process.env.GITHUB_SHA??"local",node:process.version,platform:process.platform,arch:process.arch,cpu:cpus()[0]?.model??"unknown",logicalCpus:cpus().length,samples:opts.samples,fixtureHash:digest({fixtures,correlated,sample,strategy,events}),profiles:[]};
for(const profile of fixtures){
 const i=profile.input;
 const variants=[{id:"base",name:"Base",inputs:i},{id:"higher",name:"Higher",inputs:{...i,monthlyContributionCzk:12000}},{id:"later",name:"Later",inputs:{...i,retirementAfterYears:i.retirementAfterYears+5}},{id:"lower",name:"Lower",inputs:{...i,expectedAnnualReturnPct:4}}];
 const basis={currentAge:i.currentAge,years:i.years,trials:i.trials,seed:i.seed};
 const jobs={
   monteCarlo:()=>risk.runRetirementMonteCarlo(i),
   contribution:()=>risk.solveRiskContribution(i,90,"joint",100000),
   age:()=>risk.solveRiskRetirementAge(i,90,"joint"),
   withdrawal:()=>risk.solveRiskWithdrawal(i,90,"joint",100000),
   strategies:()=>risk.compareWithdrawalStrategies(i,strategy),
   correlated:()=>risk.runCorrelatedRetirement(i,correlated),
   bootstrap:()=>risk.runHistoricalBootstrap(i,sample,[60,30,10],6),
   scenarios:()=>scenario.compareFireScenarios(variants,basis),
   crises:()=>risk.compareRetirementCrises(i,events),
 };
 const measurements=[];
 for(const [kind,run] of Object.entries(jobs)){
   // One untimed warm-up, then independent timed calls. GC, if available,
   // happens outside the measured interval. Hashing is also outside it.
   let expected=digest(run());
   const samples=[];
   for(let n=0;n<opts.samples;n++){
     globalThis.gc?.();
     const before=process.memoryUsage(),cpu=process.cpuUsage(),start=performance.now();
     const result=run();
     const wallMs=performance.now()-start,used=process.cpuUsage(cpu),after=process.memoryUsage();
     assert.equal(digest(result),expected,"Nondeterministic output: "+profile.name+"/"+kind);
     assert.ok(Number.isFinite(wallMs)&&wallMs>0);
     samples.push({wallMs,cpuMs:(used.user+used.system)/1000,rssDeltaBytes:after.rss-before.rss,heapDeltaBytes:after.heapUsed-before.heapUsed});
   }
   const entry={kind,digest:expected,wallMedianMs:median(samples.map(s=>s.wallMs)),cpuMedianMs:median(samples.map(s=>s.cpuMs)),samples};
   measurements.push(entry);
   console.log(profile.name+"/"+kind+": "+entry.wallMedianMs.toFixed(2)+" ms · "+expected.slice(0,12));
 }
 report.profiles.push({...profile,jobs:measurements});
 // Preserve completed profile even if a later profile fails.
 writeFileSync(opts.report,JSON.stringify(report,null,2)+"\n");
}
