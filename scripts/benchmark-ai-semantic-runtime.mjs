// Fixed synthetic performance workload, not a quality evaluation.
// Run in a fresh Node process for cold-load measurements. Never trains.
import {performance} from "node:perf_hooks";
import {pathToFileURL} from "node:url";
import {platform,arch,cpus} from "node:os";
import {readSemanticRuntimePackage} from "./load-ai-semantic-runtime-package.mjs";
import {createLocalSemanticRuntimeHost} from "./local-ai-semantic-runtime-host.mjs";
const questions=["Jak velký majetek mám v investicích?","Kolik mi připsalo úročení peněžních prostředků?","Na jaké částce je oceněný celý můj investiční majetek?","Jaký mám finanční přínos investic?","Mám na mysli to číslo.","999999999"];
const date="2026-12-05";
const memory=()=>{const {rss,heapUsed,external,arrayBuffers}=process.memoryUsage();return {rss,heapUsed,external,arrayBuffers};};
export function summarizeLatency(samples){
 if(!samples.length||samples.some(x=>!Number.isFinite(x)||x<0))throw Error("Invalid latency samples");
 const sorted=[...samples].sort((a,b)=>a-b);
 const percentile=p=>sorted[Math.ceil(p*sorted.length)-1];
 return {count:sorted.length,minMs:sorted[0],medianMs:percentile(.5),p95Ms:percentile(.95),maxMs:sorted.at(-1),meanMs:sorted.reduce((a,b)=>a+b,0)/sorted.length};
}
function timed(fn){const start=performance.now(),value=fn();return {value,ms:performance.now()-start};}
function workload(predict){
 for(let i=0;i<30;i++)predict(questions[i%questions.length]);
 const samples=[];let suggestions=0;
 for(let i=0;i<240;i++){
   const {value,ms}=timed(()=>predict(questions[i%questions.length]));
   samples.push(ms);
   if(value.candidate!==null&&value.candidate!=="abstain")suggestions++;
 }
 return {...summarizeLatency(samples),warmup:30,nonAbstaining:suggestions};
}
export function benchmarkLocalSemanticRuntime(path){
 const before=memory();
 const loaded=timed(()=>readSemanticRuntimePackage(path));
 const runtime=loaded.value,afterLoad=memory();
 const firstReference=timed(()=>runtime.reference(questions[0]));
 const firstConservative=timed(()=>runtime.conservative(questions[0]));
 const reference=workload(runtime.reference),conservative=workload(runtime.conservative);
 const afterInference=memory();
 // Separate host load is measured with the first runtime still resident.
 // This is NOT a second isolated cold-load measurement.
 const hosted=timed(()=>createLocalSemanticRuntimeHost(path)),host=hosted.value;
 const session=host.createSession();
 const advisory=workload(q=>session.suggest(q,date).advice);
 const afterHost=memory();
 return {schema:"financeos-semantic-runtime-performance-v1",environment:{node:process.version,platform:platform(),arch:arch(),cpu:cpus()[0]?.model??null},
   package:runtime.metadata,coldLoadMs:loaded.ms,firstReferenceMs:firstReference.ms,firstConservativeMs:firstConservative.ms,
   reference,conservative,secondLoadWithFirstRuntimeResidentMs:hosted.ms,advisory,
   memoryBytes:{before,afterLoad,afterInference,afterHost,processPeakRss:process.resourceUsage().maxRSS*1024},
   syntheticOnly:true,qualityEvaluation:false,testEvaluated:false,retrainingPerformed:false,deployable:false,executionAuthorized:false};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [flag,path,...rest]=process.argv.slice(2);
 if(flag!=="--synthetic-research-only"||!path||rest.length){
   console.error("Usage: node scripts/benchmark-ai-semantic-runtime.mjs --synthetic-research-only package.json.gz");process.exitCode=2;
 }else console.log(JSON.stringify(benchmarkLocalSemanticRuntime(path),null,2));
}
