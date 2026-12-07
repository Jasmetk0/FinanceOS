import {openSync,fstatSync,readSync,closeSync} from "node:fs";
import {compareHoldout} from "../lib/server/ai-holdout-comparison.ts";
function read(path,limit){
 const fd=openSync(path,"r");
 try{
   const stat=fstatSync(fd);
   if(!stat.isFile()||stat.size<1||stat.size>limit)throw Error("Invalid input file");
   const bytes=Buffer.alloc(stat.size+1);let count=0;
   while(count<bytes.length){const n=readSync(fd,bytes,count,bytes.length-count,null);if(!n)break;count+=n;}
   if(count!==stat.size)throw Error("Input file changed");
   return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes.subarray(0,count)));
 }finally{closeSync(fd);}
}
try{
 const [training,manifest,base,adapter,...rest]=process.argv.slice(2);
 if(!training||!manifest||!base||!adapter||rest.length){
   console.error("Usage: node scripts/compare-ai-holdout.mjs TRAINING_REPORT MANIFEST BASE_BUNDLE ADAPTER_BUNDLE");process.exitCode=2;
 }else{
   const result=compareHoldout({trainingReport:read(training,512*1024),manifest:read(manifest,64*1024),base:read(base,512*1024),adapter:read(adapter,512*1024)});
   process.stdout.write(JSON.stringify(result,null,2)+"\n");
 }
}catch{console.error("Holdout comparison rejected.");process.exitCode=1;}
