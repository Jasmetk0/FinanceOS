import {runSyntheticEvaluation} from "../lib/server/ai-evaluation.ts";
import {isPromptVariant,PROMPT_VARIANTS} from "../lib/server/ai-prompt-experiments.ts";
import {parseLocalModelName} from "../lib/server/local-model-probe.ts";
const [model,confirm,...rest]=process.argv.slice(2);
const variant=rest.length===0?"baseline":rest.length===2&&rest[0]==="--prompt"?rest[1]:null;
if(!model||parseLocalModelName(model)!==model||confirm!=="--synthetic-offline-confirmed"||!isPromptVariant(variant)){
 console.error("Usage: node scripts/evaluate-local-model.mjs <local-model> --synthetic-offline-confirmed [--prompt "+PROMPT_VARIANTS.join("|")+"]");
 console.error("Use an already installed, trusted offline Ollama model. Fixed fictional cases only.");
 process.exitCode=2;
}else{
 const controller=new AbortController();
 process.once("SIGINT",()=>controller.abort());
 try{
   const report=await runSyntheticEvaluation(model,fetch,controller.signal,variant);
   process.stdout.write(JSON.stringify(report,null,2)+"\n");
   if(report.validResponses!==report.caseCount)process.exitCode=1;
 }catch{console.error("Synthetic evaluation could not complete.");process.exitCode=1;}
}
