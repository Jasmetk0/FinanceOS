import {readFileSync} from "node:fs";
import {join} from "node:path";
import {createHash} from "node:crypto";
import {performance} from "node:perf_hooks";
import {loadClassicalEngine} from "../lib/shared/ai-classical-engine.ts";

const directory=process.argv[2];
if(!directory)throw Error("Expected export directory");
const raw=readFileSync(join(directory,"engine.json"));
const probes=JSON.parse(readFileSync(join(directory,"parity.json"),"utf8")).probes;
if(probes.length!==115)throw Error("Wrong probe count");
const start=performance.now(),engine=loadClassicalEngine(raw.toString("utf8")),loadMs=performance.now()-start;
const methods={};
for(const method of ["centroid","naive-bayes"]){
 const questions=probes.map(p=>p.question);
 for(let i=0;i<5;i++)for(const q of questions)engine.predict(q,method);
 const times=[];
 for(let i=0;i<20;i++)for(const q of questions){
   const start=performance.now();
   engine.predict(q,method);
   times.push((performance.now()-start)*1000);
 }
 times.sort((a,b)=>a-b);
 methods[method]={samples:times.length,medianMicroseconds:times[Math.floor(times.length/2)],p95Microseconds:times[Math.ceil(times.length*0.95)-1]};
}
console.log(JSON.stringify({schema:"financeos-classical-engine-benchmark-v1",modelBytes:raw.length,sha256:createHash("sha256").update(raw).digest("hex"),loadMs,methods,executionAuthorized:false,deployable:false,limitations:["Warm single-query TypeScript inference including both classifiers and advisory plan. Not a matched neural or Python speed comparison."]},null,2));
