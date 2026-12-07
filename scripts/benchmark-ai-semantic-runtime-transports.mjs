// Compare isolated processes, with identical synthetic workloads. No fitting.
import {spawnSync} from "node:child_process";
import {performance} from "node:perf_hooks";
import {pathToFileURL,fileURLToPath} from "node:url";
import {platform,arch,cpus} from "node:os";
import {readSemanticRuntimePackage,readSemanticRuntimeBytes} from "./load-ai-semantic-runtime-package.mjs";
import {loadBinarySemanticRuntimePackage} from "../training/semantic-runtime-binary.mjs";
import {summarizeLatency} from "./benchmark-ai-semantic-runtime.mjs";
const questions=["Jak velký majetek mám v investicích?","Kolik mi připsalo úročení peněžních prostředků?","Na jaké částce je oceněný celý můj investiční majetek?","Jaký mám finanční přínos investic?","Mám na mysli to číslo.","999999999"];
const memory=()=>{const {rss,heapUsed,external,arrayBuffers}=process.memoryUsage();return {rss,heapUsed,external,arrayBuffers};};
export function measureTransport(format,path){
 if(!["json","binary"].includes(format))throw Error("Invalid runtime format");
 const before=memory(),start=performance.now();
 const runtime=format==="json"?readSemanticRuntimePackage(path):loadBinarySemanticRuntimePackage(readSemanticRuntimeBytes(path));
 const loadMs=performance.now()-start,afterLoad=memory();
 const results={};
 for(const id of ["reference","conservative"]){
   for(let i=0;i<30;i++)runtime[id](questions[i%questions.length]);
   const samples=[];
   for(let i=0;i<240;i++){
     const start=performance.now();
     runtime[id](questions[i%questions.length]);
     samples.push(performance.now()-start);
   }
   results[id]=summarizeLatency(samples);
 }
 return {format,metadata:runtime.metadata,loadMs,...results,memoryBytes:{before,afterLoad,afterInference:memory(),peakRss:process.resourceUsage().maxRSS*1024}};
}
export function compareSemanticRuntimeTransports(json,binary){
 const runs=[];
 // Alternate order, three fresh processes per format. OS page cache is
 // not flushed: "cold" means fresh JS process, not cold physical disk.
 for(const format of ["json","binary","binary","json","json","binary"]){
   const child=spawnSync(process.execPath,[fileURLToPath(import.meta.url),"--measure-research-transport",format,format==="json"?json:binary],{encoding:"utf8",timeout:120000});
   if(child.status!==0)throw Error("Transport measurement failed: "+format+" "+child.stderr);
   runs.push(JSON.parse(child.stdout));
 }
 const summary=Object.fromEntries(["json","binary"].map(format=>{
   const rows=runs.filter(r=>r.format===format),median=key=>summarizeLatency(rows.map(key)).medianMs;
   return [format,{compressedBytes:rows[0].metadata.compressedBytes,medianLoadMs:median(r=>r.loadMs),
     medianPeakRssBytes:median(r=>r.memoryBytes.peakRss),medianAfterLoadRssBytes:median(r=>r.memoryBytes.afterLoad.rss),
     medianReferenceMs:median(r=>r.reference.medianMs),medianConservativeMs:median(r=>r.conservative.medianMs)}];
 }));
 return {schema:"financeos-semantic-runtime-transport-benchmark-v1",environment:{node:process.version,platform:platform(),arch:arch(),cpu:cpus()[0]?.model??null},
   freshProcesses:true,physicalDiskCacheFlushed:false,retrainingPerformed:false,testEvaluated:false,qualityEvaluation:false,deployable:false,summary,runs};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [flag,a,b,...rest]=process.argv.slice(2);
 if(rest.length||!a||!b||!["--compare-research-transports","--measure-research-transport"].includes(flag)){
   console.error("Usage: node scripts/benchmark-ai-semantic-runtime-transports.mjs --compare-research-transports source.json.gz target.f64.gz");process.exitCode=2;
 }else console.log(JSON.stringify(flag==="--compare-research-transports"?compareSemanticRuntimeTransports(a,b):measureTransport(a,b),null,2));
}
