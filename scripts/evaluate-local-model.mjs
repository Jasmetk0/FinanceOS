import {runSyntheticEvaluation} from "../lib/server/ai-evaluation.ts";
import {parseLocalModelName} from "../lib/server/local-model-probe.ts";
const [model,confirm,...rest]=process.argv.slice(2);
if(!model||parseLocalModelName(model)!==model||confirm!=="--synthetic-offline-confirmed"||rest.length){
 console.error("Usage: node scripts/evaluate-local-model.mjs <local-model> --synthetic-offline-confirmed");
 console.error("Use an already installed, trusted offline Ollama model. Fixed fictional cases only.");
 process.exitCode=2;
}else{
 const controller=new AbortController();
 process.once("SIGINT",()=>controller.abort());
 try{
   const report=await runSyntheticEvaluation(model,fetch,controller.signal);
   process.stdout.write(JSON.stringify(report,null,2)+"\n");
   if(report.validResponses!==report.caseCount)process.exitCode=1;
 }catch{console.error("Synthetic evaluation could not complete.");process.exitCode=1;}
}
