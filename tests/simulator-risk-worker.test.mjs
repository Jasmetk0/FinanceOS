import test from "node:test";
import assert from "node:assert/strict";
import {dispatchRiskJob} from "../lib/simulator/risk-jobs.ts";
import {createRiskWorkerClient,RISK_CANCELLED,riskWorkerCount} from "../lib/simulator/risk-worker-client.ts";
import {alignFireScenarios,assembleFireComparison,compareFireScenarios} from "../lib/simulator/fire-scenario-comparison.ts";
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

test("parallel group honors concurrency, preserves input order and exact results",async()=>{
 const ports=[],c=createRiskWorkerClient(()=>{const p=mock();ports.push(p);return p;});
 const jobs=[1,2,3,4].map(seed=>({kind:"monteCarlo",args:[{...input,seed}]}));
 const promise=c.runBatch(jobs,2);
 assert.equal(ports.length,2);
 const reply=p=>p.onmessage({data:dispatchRiskJob(p.sent)});
 reply(ports[1]);assert.equal(ports.length,3);reply(ports[0]);assert.equal(ports.length,4);
 reply(ports[3]);reply(ports[2]);
 assert.deepEqual(await promise,jobs.map(j=>dispatchRiskJob(j).result));
 assert.ok(ports.every(p=>p.terminated===1));
 assert.equal(riskWorkerCount(4,1),1);assert.equal(riskWorkerCount(4,4),3);assert.equal(riskWorkerCount(4,32),4);
});
test("group failure or cancellation terminates all running workers and skips queued work",async()=>{
 const ports=[],c=createRiskWorkerClient(()=>{const p=mock();ports.push(p);return p;});
 const p=c.runBatch([job,job,job],2),rejected=assert.rejects(p,/bad/);
 ports[0].onmessage({data:{ok:false,error:"bad"}});await rejected;
 assert.equal(ports.length,2);assert.ok(ports.every(p=>p.terminated===1));
 const q=c.runBatch([job,job,job],2),cancelled=assert.rejects(q,new RegExp(RISK_CANCELLED));
 c.cancel();await cancelled;assert.equal(ports.length,4);assert.ok(ports.every(p=>p.terminated===1));
});

test("independent parallel scenario results assemble byte-identically to sequential comparison",async()=>{
 const records=[{id:"a",name:"A",inputs:input},{id:"b",name:"B",inputs:{...input,monthlyContributionCzk:10000}}];
 const basis={currentAge:30,years:3,trials:100,seed:123};
 const aligned=alignFireScenarios(records,basis);
 const ports=[],c=createRiskWorkerClient(()=>{const p=mock();ports.push(p);return p;});
 const promise=c.runBatch(aligned.map(s=>({kind:"monteCarlo",args:[s.inputs]})),2);
 for(const p of [...ports].reverse())p.onmessage({data:dispatchRiskJob(p.sent)});
 assert.deepEqual(assembleFireComparison(aligned,basis,await promise),compareFireScenarios(records,basis));
});
