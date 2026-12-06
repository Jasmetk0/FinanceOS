// Refit only the locked training split, verifying exact learned weights
// before exposing advisory predictors. This script NEVER predicts test rows.
import {createHash} from "node:crypto";
import {pathToFileURL} from "node:url";
import {buildSemanticDiversityCorpus,buildSemanticDiversityManifest} from "./export-ai-semantic-diversity-corpus.mjs";
import {neuralRegularizationConfigs} from "./experiment-ai-semantic-neural-regularization.mjs";
import {fitSemanticNeural,createSemanticNeuralPredictor} from "../training/semantic-neural.mjs";
import {fitSemanticClassifier,createSemanticClassifier} from "../training/semantic-classifier.mjs";
import {fuseSemanticRanks,selectEnsembleCandidate} from "../training/semantic-ensemble.mjs";
import {semanticEvaluationProtocol as protocol,lockedModelHashes} from "../training/semantic-evaluation-protocol.mjs";
const hash=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
export function assertLockedSemanticManifest(manifest){
 if(manifest.datasetSha256!==protocol.datasetSha256)throw Error("Locked dataset changed");
 for(const split of ["train","validation","test"]){
   if(manifest.splits[split].sha256!==protocol[split+"Sha256"]||manifest.splits[split].rows!==protocol.splitCounts[split])throw Error("Locked split changed: "+split);
 }
}
export function assertLockedSemanticModel(id,model){
 if(!Object.hasOwn(lockedModelHashes,id)||hash(model)!==lockedModelHashes[id])throw Error("Locked learned model changed: "+id);
}
export function createLockedSemanticCandidates(){
 const manifest=buildSemanticDiversityManifest();
 assertLockedSemanticManifest(manifest);
 const train=buildSemanticDiversityCorpus().filter(r=>r.split==="train");
 if(hash(train)!==protocol.trainSha256)throw Error("Locked training rows changed");
 const members=new Map(),configs=new Map(neuralRegularizationConfigs().map(x=>[x.id,x.config]));
 let classes=null;
 for(const id of protocol.candidates[1].members){
   const neural=configs.has(id);
   const model=neural?fitSemanticNeural(train,configs.get(id)).model:fitSemanticClassifier(train,id.slice("bayes-".length));
   assertLockedSemanticModel(id,model);
   if(classes===null)classes=model.classes;
   if(JSON.stringify(classes)!==JSON.stringify(model.classes))throw Error("Locked class inventory mismatch");
   members.set(id,neural?createSemanticNeuralPredictor(model):createSemanticClassifier(model));
 }
 if(classes.length!==34||!classes.includes("abstain"))throw Error("Locked class inventory changed");
 return Object.freeze({
   reference(question){
     const result=members.get(protocol.candidates[0].members[0])(question);
     return {candidate:result.candidate,ranking:result.ranking};
   },
   conservative(question){
     const fusion=fuseSemanticRanks(protocol.candidates[1].members.map(id=>members.get(id)(question)),classes);
     const selected=selectEnsembleCandidate(fusion,protocol.candidates[1].policy);
     return {...selected,ranking:fusion.ranking};
   }
 });
}
export function scoreLockedSemanticPredictions(rows,predict,split){
 if(split!=="validation"||rows.some(r=>r.split!==split))throw Error("Lock verification uses validation only");
 const results=rows.map(r=>({id:r.id,expected:r.target.operation??"abstain",candidate:predict(r.question).candidate}));
 const accepted=results.filter(r=>r.candidate!=="abstain"),correctAccepted=accepted.filter(r=>r.candidate===r.expected).length;
 return {total:results.length,correct:results.filter(r=>r.candidate===r.expected).length,accepted:accepted.length,correctAccepted,
   wrongAccepted:accepted.length-correctAccepted,unsupportedAccepted:accepted.filter(r=>r.expected==="abstain").length,
   acceptedPrecision:accepted.length?correctAccepted/accepted.length:null};
}
export function verifyLockedSemanticCandidates(){
 const predictors=createLockedSemanticCandidates();
 const validation=buildSemanticDiversityCorpus().filter(r=>r.split==="validation");
 const reference=scoreLockedSemanticPredictions(validation,predictors.reference,"validation");
 const conservative=scoreLockedSemanticPredictions(validation,predictors.conservative,"validation");
 if(reference.correct!==58||reference.unsupportedAccepted!==0||conservative.correct!==46||conservative.accepted!==42||
    conservative.correctAccepted!==40||conservative.wrongAccepted!==2||conservative.unsupportedAccepted!==0)throw Error("Locked validation behavior changed");
 return {schema:"financeos-semantic-evaluation-lock-v1",protocol,protocolSha256:hash({protocol,lockedModelHashes}),
   lockedModelHashes,validation:{reference,conservative},testEvaluated:false,independentReview:false,
   trainingApproved:false,executionAuthorized:false,deployable:false};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const args=process.argv.slice(2);
 if(args.length!==1||args[0]!=="--synthetic-research-only"){
   console.error("Usage: node scripts/verify-ai-semantic-evaluation-lock.mjs --synthetic-research-only");process.exitCode=2;
 }else console.log(JSON.stringify(verifyLockedSemanticCandidates(),null,2));
}
