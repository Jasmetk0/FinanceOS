// Fixed ensemble experiment: learn each member once, cache validation
// rankings, compare equal-weight rank fusion without test-set inference.
import {createHash} from "node:crypto";
import {pathToFileURL} from "node:url";
import {buildSemanticDiversityCorpus,buildSemanticDiversityManifest} from "./export-ai-semantic-diversity-corpus.mjs";
import {neuralRegularizationConfigs} from "./experiment-ai-semantic-neural-regularization.mjs";
import {fitSemanticNeural,createSemanticNeuralPredictor} from "../training/semantic-neural.mjs";
import {fitSemanticClassifier,createSemanticClassifier} from "../training/semantic-classifier.mjs";
import {fuseSemanticRanks,ensemblePolicies,evaluateEnsemblePolicy} from "../training/semantic-ensemble.mjs";
const hash=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
export function ensembleGroups(){
 const hybrid=["hybrid-baseline","hybrid-baseline-repeat","hybrid-mask","hybrid-mask-repeat"];
 const neural=[...hybrid,"char-baseline","char-baseline-repeat"];
 return [{id:"hybrid-seeds",members:hybrid.slice(0,2)},
   {id:"hybrid-diversity",members:hybrid},{id:"neural-diversity",members:neural},
   {id:"neural-statistical",members:[...neural,"bayes-char","bayes-hybrid"]}];
}
export function runSemanticEnsembleExperiment(){
 const rows=buildSemanticDiversityCorpus(),manifest=buildSemanticDiversityManifest();
 const train=rows.filter(r=>r.split==="train"),validation=rows.filter(r=>r.split==="validation");
 const groups=ensembleGroups(),needed=new Set(groups.flatMap(g=>g.members));
 const models=new Map();
 for(const {id,config} of neuralRegularizationConfigs().filter(x=>needed.has(x.id))){
   const {model}=fitSemanticNeural(train,config);
   models.set(id,{model,predict:createSemanticNeuralPredictor(model)});
 }
 for(const kind of ["char","hybrid"]){
   const model=fitSemanticClassifier(train,kind);
   models.set("bayes-"+kind,{model,predict:createSemanticClassifier(model)});
 }
 const classes=[...models.values()][0].model.classes;
 for(const {model} of models.values())if(JSON.stringify(model.classes)!==JSON.stringify(classes))throw Error("Inconsistent ensemble classes");
 const cached=validation.map(r=>({id:r.id,split:r.split,expected:r.target.operation??"abstain",
   predictions:new Map([...models].map(([id,m])=>[id,m.predict(r.question)]))}));
 const policies=ensemblePolicies();
 const results=groups.flatMap(group=>{
   const fused=cached.map(r=>({id:r.id,split:r.split,expected:r.expected,
     fusion:fuseSemanticRanks(group.members.map(id=>r.predictions.get(id)),classes)}));
   return policies.map(policy=>({group,policy,evaluation:evaluateEnsemblePolicy(fused,policy)}));
 });
 const individual=[...models].map(([id])=>{
   const correct=cached.filter(r=>r.predictions.get(id).candidate===r.expected).length;
   const unsupportedAccepted=cached.filter(r=>r.expected==="abstain"&&r.predictions.get(id).candidate!=="abstain").length;
   return {id,correct,unsupportedAccepted};
 });
 return {schema:"financeos-semantic-ensemble-experiment-v1",datasetSha256:manifest.datasetSha256,
   trainSha256:manifest.splits.train.sha256,validationSha256:manifest.splits.validation.sha256,
   trainingRows:train.length,validationRows:validation.length,classes:classes.length,
   modelIdentities:[...models].map(([id,m])=>({id,modelSha256:hash(m.model)})),
   designSha256:hash({groups,policies}),syntheticOnly:true,independentReview:false,trainingApproved:false,
   testEvaluated:false,selectedEnsemble:null,confidenceCalibrated:false,executionAuthorized:false,deployable:false,
   individual,results};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const args=process.argv.slice(2);
 if(args.length!==1||args[0]!=="--synthetic-research-only"){
   console.error("Usage: node scripts/experiment-ai-semantic-ensemble.mjs --synthetic-research-only");process.exitCode=2;
 }else console.log(JSON.stringify(runSemanticEnsembleExperiment(),null,2));
}
