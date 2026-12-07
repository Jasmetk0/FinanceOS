// Fixed offline MLP comparison. Validation is scored only after training.
import {createHash} from "node:crypto";
import {pathToFileURL} from "node:url";
import {buildSemanticDiversityCorpus,buildSemanticDiversityManifest} from "./export-ai-semantic-diversity-corpus.mjs";
import {fitSemanticNeural,evaluateSemanticNeural} from "../training/semantic-neural.mjs";
const hash=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
export function neuralExperimentConfigs(){
 return ["word","char","hybrid"].map(kind=>({kind,hidden:32,epochs:60,learningRate:.12,seed:1729}));
}
export function runSemanticNeuralExperiment(){
 const rows=buildSemanticDiversityCorpus(),manifest=buildSemanticDiversityManifest();
 const train=rows.filter(r=>r.split==="train"),validation=rows.filter(r=>r.split==="validation");
 const experiments=neuralExperimentConfigs().map(config=>{
   const {model,training}=fitSemanticNeural(train,config);
   return {config,modelSha256:hash(model),vocabularySize:model.features.length,training,evaluation:evaluateSemanticNeural(model,validation)};
 });
 return {schema:"financeos-semantic-neural-experiment-v1",datasetSha256:manifest.datasetSha256,
   trainSha256:manifest.splits.train.sha256,validationSha256:manifest.splits.validation.sha256,
   trainingRows:train.length,validationRows:validation.length,classes:34,algorithm:"sparse-tanh-mlp-softmax-sgd",
   syntheticOnly:true,independentReview:false,trainingApproved:false,researchTrainingPerformed:true,
   testEvaluated:false,selectedModel:null,confidenceCalibrated:false,executionAuthorized:false,deployable:false,experiments};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const args=process.argv.slice(2);
 if(args.length!==1||args[0]!=="--synthetic-research-only"){
   console.error("Usage: node scripts/experiment-ai-semantic-neural.mjs --synthetic-research-only");process.exitCode=2;
 }else console.log(JSON.stringify(runSemanticNeuralExperiment(),null,2));
}
