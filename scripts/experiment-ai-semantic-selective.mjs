// Fixed development-only comparison of selective policies, using the
// same training and validation rows as phase 141. Never infer on test rows.
import {createHash} from "node:crypto";
import {pathToFileURL} from "node:url";
import {buildSemanticDiversityCorpus,buildSemanticDiversityManifest} from "./export-ai-semantic-diversity-corpus.mjs";
import {fitSemanticClassifier,createSemanticClassifier} from "../training/semantic-classifier.mjs";
import {semanticSelectivePolicies,evaluateSemanticSelectivePolicy,semanticSelectiveFrontier} from "../training/semantic-selective.mjs";
const hash=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
export function runSemanticSelectiveExperiment(){
 const rows=buildSemanticDiversityCorpus(),manifest=buildSemanticDiversityManifest();
 const train=rows.filter(r=>r.split==="train"),validation=rows.filter(r=>r.split==="validation");
 const models=["word","char","hybrid"].map(kind=>({kind,model:fitSemanticClassifier(train,kind)}));
 const predictors=models.map(({kind,model})=>[kind,createSemanticClassifier(model)]);
 // Cache predictions once per validation question, independently of policy.
 const observations=validation.map(r=>({id:r.id,split:r.split,expected:r.target.operation??"abstain",
   predictions:Object.fromEntries(predictors.map(([kind,predict])=>[kind,predict(r.question)]))}));
 const policies=semanticSelectivePolicies();
 const results=policies.map(policy=>({policy,evaluation:evaluateSemanticSelectivePolicy(observations,policy)}));
 return {schema:"financeos-semantic-selective-experiment-v1",datasetSha256:manifest.datasetSha256,
   trainSha256:manifest.splits.train.sha256,validationSha256:manifest.splits.validation.sha256,
   policyGridSha256:hash(policies),trainingRows:train.length,validationRows:validation.length,
   modelIdentities:models.map(({kind,model})=>({kind,modelSha256:hash(model)})),
   syntheticOnly:true,independentReview:false,trainingApproved:false,researchTrainingPerformed:true,
   testEvaluated:false,selectedPolicy:null,confidenceCalibrated:false,executionAuthorized:false,deployable:false,
   policyCount:results.length,frontier:semanticSelectiveFrontier(results),results};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const args=process.argv.slice(2);
 if(args.length!==1||args[0]!=="--synthetic-research-only"){
   console.error("Usage: node scripts/experiment-ai-semantic-selective.mjs --synthetic-research-only");process.exitCode=2;
 }else console.log(JSON.stringify(runSemanticSelectiveExperiment(),null,2));
}
