// Fixed baseline comparison, no test inference or deployment.
import {createHash} from "node:crypto";
import {pathToFileURL} from "node:url";
import {buildSemanticDiversityCorpus,buildSemanticDiversityManifest} from "./export-ai-semantic-diversity-corpus.mjs";
import {fitSemanticClassifier,evaluateSemanticClassifier} from "../training/semantic-classifier.mjs";
const hash=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
export function runSemanticClassifierExperiment(){
 const rows=buildSemanticDiversityCorpus(),manifest=buildSemanticDiversityManifest();
 const train=rows.filter(r=>r.split==="train"),validation=rows.filter(r=>r.split==="validation");
 const experiments=["word","char","hybrid"].map(kind=>{
   const model=fitSemanticClassifier(train,kind),evaluation=evaluateSemanticClassifier(model,validation);
   return {kind,modelSha256:hash(model),vocabularySize:model.features.length,learnedCountEntries:model.learned.reduce((n,c)=>n+c.counts.length,0),evaluation};
 });
 return {schema:"financeos-semantic-classifier-experiment-v1",datasetSha256:manifest.datasetSha256,
   trainSha256:manifest.splits.train.sha256,validationSha256:manifest.splits.validation.sha256,
   trainingRows:train.length,validationRows:validation.length,classes:34,algorithm:"multinomial-naive-bayes-binary-document-features",
   syntheticOnly:true,independentReview:false,trainingApproved:false,researchTrainingPerformed:true,
   testEvaluated:false,selectedModel:null,executionAuthorized:false,deployable:false,experiments};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 if(process.argv.slice(2).join(" ")!=="--synthetic-research-only"){
   console.error("Usage: node scripts/experiment-ai-semantic-classifier.mjs --synthetic-research-only");process.exitCode=2;
 }else console.log(JSON.stringify(runSemanticClassifierExperiment(),null,2));
}
