import fs from "node:fs";
import path from "node:path";
import {parseExperimentRequest,runModelExperiment} from "../lib/server/ai-experiment-runner.ts";
const [confirm,repeatFlag,repeatValue,promptFlag,variant,outputFlag,output,...models]=process.argv.slice(2);
const raw={confirmed:confirm==="--synthetic-offline-confirmed",repeats:/^[2-5]$/.test(repeatValue??"")?Number(repeatValue):NaN,variant,models};
const usage=()=>console.error("Usage: node scripts/run-ai-experiment.mjs --synthetic-offline-confirmed --repeats 2 --prompt baseline --output <new-directory> <model1> <model2> ...");
if(repeatFlag!=="--repeats"||promptFlag!=="--prompt"||outputFlag!=="--output"||!output||!parseExperimentRequest(raw)){
 usage();process.exitCode=2;
}else{
 const controller=new AbortController();
 const cancel=()=>controller.abort();
 process.once("SIGINT",cancel);process.once("SIGTERM",cancel);
 try{
   const dir=path.resolve(output);
   // Never overwrite. The directory is reserved only after a complete batch.
   if(fs.existsSync(dir)||!fs.statSync(path.dirname(dir)).isDirectory())throw Error("Output must be new");
   const result=await runModelExperiment(raw,fetch,controller.signal,p=>{
     if(p.completedCases%40===0||p.completedCases===p.totalCases)console.error("Completed "+p.completedCases+"/"+p.totalCases+" cases; round "+p.round+"; "+p.model);
   });
   if(controller.signal.aborted)throw Error("Experiment cancelled");
   fs.mkdirSync(dir);
   for(let i=0;i<result.bundles.length;i++)fs.writeFileSync(path.join(dir,result.manifest.runs[i].file),JSON.stringify(result.bundles[i],null,2)+"\n",{flag:"wx",mode:0o600});
   // Manifest written last: directories without it are incomplete.
   fs.writeFileSync(path.join(dir,"manifest.json"),JSON.stringify(result.manifest,null,2)+"\n",{flag:"wx",mode:0o600});
   process.stdout.write(JSON.stringify(result.manifest,null,2)+"\n");
   if(result.manifest.runs.some(r=>r.validResponses!==r.caseCount)||!result.manifest.distinctReportHashes)process.exitCode=1;
 }catch{
   console.error("Experiment failed or was cancelled. No complete result may be inferred from a missing manifest.");
   process.exitCode=1;
 }finally{process.removeListener("SIGINT",cancel);process.removeListener("SIGTERM",cancel);}
}
