import fs from "node:fs";
import {compareModelCandidates} from "../lib/server/ai-model-selection.ts";
import {MAX_STUDIO_BYTES} from "../lib/server/ai-evaluation-studio.ts";
function read(path){
 const fd=fs.openSync(path,"r");
 try{
   const stat=fs.fstatSync(fd);
   if(!stat.isFile()||stat.size<1||stat.size>MAX_STUDIO_BYTES)throw Error("Invalid bundle size");
   const bytes=Buffer.alloc(stat.size+1);
   let count=0;
   while(count<bytes.length){
     const n=fs.readSync(fd,bytes,count,bytes.length-count,null);
     if(!n)break;
     count+=n;
   }
   if(count!==stat.size)throw Error("Bundle changed during read");
   return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes.subarray(0,count)));
 }finally{fs.closeSync(fd);}
}
try{
 const [confirm,...paths]=process.argv.slice(2);
 if(confirm!=="--reviewed-bundles"||paths.length<4||paths.length>30)throw Error("Invalid selection arguments");
 const result=compareModelCandidates(paths.map(read));
 process.stdout.write(JSON.stringify(result,null,2)+"\n");
}catch{
 console.error("Usage: node scripts/select-ai-model.mjs --reviewed-bundles <bundle.json> ... (2–6 candidates, 2–5 equal runs each)");
 console.error("Selection requires current-suite studio bundles, matching prompts and distinct report hashes.");
 process.exitCode=2;
}
