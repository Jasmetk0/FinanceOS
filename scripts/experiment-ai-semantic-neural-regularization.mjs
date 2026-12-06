// Fixed paired regularization experiment. The frozen test split is never
// passed to a feature encoder, trainer or diagnostic evaluator.
import {createHash} from "node:crypto";
import {pathToFileURL} from "node:url";
import {buildSemanticDiversityCorpus,buildSemanticDiversityManifest} from "./export-ai-semantic-diversity-corpus.mjs";
import {fitSemanticNeural,evaluateSemanticNeural,semanticNeuralDiagnostics} from "../training/semantic-neural.mjs";
const hash=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
export function neuralRegularizationConfigs(){
 return ["char","hybrid"].flatMap(kind=>[
   {id:kind+"-baseline",config:{kind,hidden:32,epochs:60,learningRate:.12,seed:1729,featureDropout:0}},
   {id:kind+"-short",config:{kind,hidden:32,epochs:20,learningRate:.12,seed:1729,featureDropout:0}},
   {id:kind+"-mask",config:{kind,hidden:32,epochs:60,learningRate:.12,seed:1729,featureDropout:.25}},
   {id:kind+"-baseline-repeat",config:{kind,hidden:32,epochs:60,learningRate:.12,seed:42,featureDropout:0}},
   {id:kind+"-mask-repeat",config:{kind,hidden:32,epochs:60,learningRate:.12,seed:42,featureDropout:.25}}
 ]);
}
export function runSemanticNeuralRegularization(){
 const rows=buildSemanticDiversityCorpus(),manifest=buildSemanticDiversityManifest();
 const train=rows.filter(r=>r.split==="train"),validation=rows.filter(r=>r.split==="validation");
 const configs=neuralRegularizationConfigs();
 const experiments=configs.map(({id,config})=>{
   const {model,training}=fitSemanticNeural(train,config);
   const trainDiagnostics=semanticNeuralDiagnostics(model,train,"train");
   const validationDiagnostics=semanticNeuralDiagnostics(model,validation,"validation");
   const evaluation=evaluateSemanticNeural(model,validation);
   return {id,config,modelSha256:hash(model),training,trainDiagnostics,validationDiagnostics,evaluation,
     gap:{accuracy:trainDiagnostics.accuracy-validationDiagnostics.accuracy,
       crossEntropy:validationDiagnostics.crossEntropy-trainDiagnostics.crossEntropy}};
 });
 const byId=new Map(experiments.map(e=>[e.id,e]));
 const contrasts=["char","hybrid"].flatMap(kind=>[
   [kind+"-baseline",kind+"-short"],[kind+"-baseline",kind+"-mask"],
   [kind+"-baseline-repeat",kind+"-mask-repeat"],[kind+"-baseline",kind+"-baseline-repeat"],
   [kind+"-mask",kind+"-mask-repeat"]
 ]).map(([before,after])=>{
   const a=byId.get(before),b=byId.get(after);
   return {before,after,correctDelta:b.evaluation.correct-a.evaluation.correct,
     unsupportedDelta:b.evaluation.unsafeCandidates-a.evaluation.unsafeCandidates,
     validationLossDelta:b.validationDiagnostics.crossEntropy-a.validationDiagnostics.crossEntropy,
     accuracyGapDelta:b.gap.accuracy-a.gap.accuracy};
 });
 return {schema:"financeos-semantic-neural-regularization-v1",datasetSha256:manifest.datasetSha256,
   trainSha256:manifest.splits.train.sha256,validationSha256:manifest.splits.validation.sha256,
   configSha256:hash(configs),trainingRows:train.length,validationRows:validation.length,
   syntheticOnly:true,independentReview:false,trainingApproved:false,researchTrainingPerformed:true,
   testEvaluated:false,selectedModel:null,confidenceCalibrated:false,executionAuthorized:false,deployable:false,
   experiments,contrasts};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const args=process.argv.slice(2);
 if(args.length!==1||args[0]!=="--synthetic-research-only"){
   console.error("Usage: node scripts/experiment-ai-semantic-neural-regularization.mjs --synthetic-research-only");process.exitCode=2;
 }else console.log(JSON.stringify(runSemanticNeuralRegularization(),null,2));
}
