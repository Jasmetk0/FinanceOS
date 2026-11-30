import test from "node:test";
import assert from "node:assert/strict";
import {dispatchRiskJob} from "../lib/simulator/risk-jobs.ts";
import {createRiskWorkerClient,RISK_CANCELLED} from "../lib/simulator/risk-worker-client.ts";
import {RETIREMENT_RISK_DEFAULTS,runRetirementMonteCarlo,compareRetirementCrises,solveRiskContribution} from "../lib/simulator/risk.ts";
const input={...RETIREMENT_RISK_DEFAULTS,years:2,retirementAfterYears:1,trials:100};
const job={kind:"monteCarlo",args:[input]};
function mock(){
 return {onmessage:null,onerror:null,onmessageerror:null,terminated:0,sent:null,postMessage(v){this.sent=v;},terminate(){this.terminated++;}};
}
test("dispatcher preserves deterministic results and catches invalid requests",()=>{
 assert.deepEqual(dispatchRiskJob(job),{ok:true,result:runRetirementMonteCarlo(input)});
 const e=[{startMonth:12,durationMonths:1,lossPct:30}];
 assert.deepEqual(dispatchRiskJob({kind:"crises",args:[input,e]}),{ok:true,result:compareRetirementCrises(input,e)});
 assert.deepEqual(dispatchRiskJob({kind:"contribution",args:[input,90,"joint",10000]}),{ok:true,result:solveRiskContribution(input,90,"joint",10000)});
 assert.equal(dispatchRiskJob({kind:"invalid"}).ok,false);
 assert.equal(dispatchRiskJob({kind:"monteCarlo",args:[{...input,trials:1}]}).ok,false);
});
test("worker client posts once, settles success and releases slot",async()=>{
 const p=mock(),c=createRiskWorkerClient(()=>p),promise=c.run(job);
 assert.deepEqual(p.sent,job);p.onmessage({data:dispatchRiskJob(job)});
 assert.deepEqual(await promise,runRetirementMonteCarlo(input));assert.equal(p.terminated,1);
});
test("cancel terminates immediately and stale replies cannot settle new job",async()=>{
 const a=mock(),b=mock();let n=0;const c=createRiskWorkerClient(()=>n++===0?a:b);
 const first=c.run(job),late=a.onmessage;
 const rejected=assert.rejects(first,new RegExp(RISK_CANCELLED));c.cancel();await rejected;
 assert.equal(a.terminated,1);const second=c.run(job);
 late({data:{ok:false,error:"stale"}});b.onmessage({data:dispatchRiskJob(job)});
 assert.deepEqual(await second,runRetirementMonteCarlo(input));assert.equal(b.terminated,1);
});
test("single active job, worker failures and clone failures release the slot",async()=>{
 const a=mock(),b=mock(),c=createRiskWorkerClient(()=>a),d=createRiskWorkerClient(()=>b);
 const p=c.run(job);await assert.rejects(d.run(job),/Jiný výpočet/);
 const rejected=assert.rejects(p,/bad worker/);a.onerror({message:"bad worker",preventDefault(){}});await rejected;
 const q=d.run(job),qRejected=assert.rejects(q,/nelze načíst/);b.onmessageerror();await qRejected;
 const bad=mock();bad.postMessage=()=>{throw new Error("clone");};
 await assert.rejects(createRiskWorkerClient(()=>bad).run(job),/clone/);assert.equal(bad.terminated,1);
 await assert.rejects(createRiskWorkerClient(()=>{throw new Error("unsupported");}).run(job),/unsupported/);
 const z=mock(),last=createRiskWorkerClient(()=>z).run(job);z.onmessage({data:{ok:false,error:"invalid"}});await assert.rejects(last,/invalid/);
});
