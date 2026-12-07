import fs from "node:fs";
import {adapterRuntimePrompts,adapterRuntimeBundles,checkAdapterRuntimeTraining,holdoutRuntimeBundles} from "../lib/server/ai-adapter-runtime.ts";
import {holdoutPromptBatch} from "../lib/server/ai-holdout.ts";
import {compareAdapterImprovement} from "../lib/server/ai-improvement-analytics.ts";
function read(){
 const chunks=[];let total=0;
 for(;;){
   const b=Buffer.allocUnsafe(65536),n=fs.readSync(0,b,0,b.length,null);
   if(!n)break;
   total+=n;if(total>8*1024*1024)throw Error("Input too large");
   chunks.push(b.subarray(0,n));
 }
 return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(Buffer.concat(chunks)));
}
try{
 const [action,...rest]=process.argv.slice(2);
 if(rest.length)throw Error("Invalid arguments");
 const result=action==="prompts"?adapterRuntimePrompts():action==="check-training"?checkAdapterRuntimeTraining(read()):action==="bundles"?adapterRuntimeBundles(read()):action==="holdout-prompts"?holdoutPromptBatch():action==="holdout-bundles"?holdoutRuntimeBundles(read()):action==="compare-development"?compareAdapterImprovement(read()):null;
 if(!result)throw Error("Invalid action");
 process.stdout.write(JSON.stringify(result)+"\n");
}catch{console.error("Adapter runtime input rejected.");process.exitCode=1;}
