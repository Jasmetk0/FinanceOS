import {inspectHoldout,holdoutPromptBatch,holdoutReviewMaterial} from "../lib/server/ai-holdout.ts";
const [action,...rest]=process.argv.slice(2);
try{
 if(rest.length||!["manifest","prompts","review"].includes(action)){
   console.error("Usage: node scripts/inspect-ai-holdout.mjs manifest|prompts|review");process.exitCode=2;
 }else{
   const result=action==="manifest"?inspectHoldout():action==="prompts"?holdoutPromptBatch():holdoutReviewMaterial();
   process.stdout.write(JSON.stringify(result,null,2)+"\n");
 }
}catch{console.error("Holdout validation failed.");process.exitCode=1;}
