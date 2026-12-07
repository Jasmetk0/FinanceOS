// Locked research evaluation. No fitting on test rows, no selection,
// thresholds, or automatic promotion based on the observed test scores.
import {createHash} from "node:crypto";
import {pathToFileURL} from "node:url";
import {buildSemanticDiversityCorpus,buildSemanticDiversityManifest} from "./export-ai-semantic-diversity-corpus.mjs";
import {semanticEvaluationProtocol as protocol,lockedModelHashes} from "../training/semantic-evaluation-protocol.mjs";
import {assertLockedSemanticManifest,createLockedSemanticCandidates} from "./verify-ai-semantic-evaluation-lock.mjs";
const hash=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
export const expectedProtocolSha256="bb70783fe011c31a91dcece1f6064a99859c9368de7232ae0e2acf0a284a6cc2";
export function assertFrozenEvaluationInputs(manifest,testRows){
 assertLockedSemanticManifest(manifest);
 if(hash({protocol,lockedModelHashes})!==expectedProtocolSha256)throw Error("Pre-test protocol changed");
 if(!Array.isArray(testRows)||testRows.length!==protocol.splitCounts.test||testRows.some(r=>r.split!=="test")||hash(testRows)!==protocol.testSha256)
   throw Error("Frozen test rows changed");
}
export function summarizeFrozenPredictions(observations){
 const total=observations.length;
 const accepted=observations.filter(o=>o.candidate!=="abstain");
 const supported=observations.filter(o=>o.expected!=="abstain");
 const unsupported=total-supported.length;
 const correctAccepted=accepted.filter(o=>o.candidate===o.expected).length;
 const unsupportedAccepted=accepted.filter(o=>o.expected==="abstain").length;
 const correct=correctAccepted+unsupported-unsupportedAccepted;
 return {total,supported:supported.length,unsupported,correct,accuracy:total?correct/total:null,
   rawTop3Correct:observations.filter(o=>o.top3.includes(o.expected)).length,
   accepted:accepted.length,correctAccepted,wrongAccepted:accepted.length-correctAccepted,
   unsupportedAccepted,rejectedSupported:supported.filter(o=>o.candidate==="abstain").length,
   rejectedUnsupported:unsupported-unsupportedAccepted,
   acceptedPrecision:accepted.length?correctAccepted/accepted.length:null,
   coverage:total?accepted.length/total:null,
   supportedRecall:supported.length?correctAccepted/supported.length:null};
}
export function assessFrozenResearchScreen(id,m){
 const s=protocol.screens[id];
 if(!s||!Object.hasOwn(protocol.screens,id))throw Error("Unknown locked candidate");
 if(m.total!==protocol.splitCounts.test)throw Error("Research screen requires full frozen test");
 const checks=id==="reference"?{
   overallCorrect:m.correct>=s.minimumCorrect,
   unsupportedAccepted:m.unsupportedAccepted<=s.maximumUnsupportedAccepted
 }:{
   acceptedCount:m.accepted>=s.minimumAccepted,
   acceptedPrecision:m.accepted>0&&m.correctAccepted*s.minimumAcceptedPrecisionDenominator>=m.accepted*s.minimumAcceptedPrecisionNumerator,
   unsupportedAccepted:m.unsupportedAccepted<=s.maximumUnsupportedAccepted
 };
 return {checks,passed:Object.values(checks).every(Boolean),releaseAuthorized:false};
}
export function scoreFrozenCandidate(rows,predict,classes){
 if(rows.some(r=>r.split!=="test"))throw Error("Frozen test scorer requires test rows");
 const inventory=new Set(classes);
 if(inventory.size!==34||!inventory.has("abstain"))throw Error("Invalid locked class inventory");
 const observations=rows.map(r=>{
   const expected=r.target.operation??"abstain";
   if(!inventory.has(expected))throw Error("Invalid expected class");
   const p=predict(r.question);
   if(!p||!inventory.has(p.candidate)||!Array.isArray(p.ranking)||new Set(p.ranking).size!==p.ranking.length||
      p.ranking.some(c=>!inventory.has(c))||(p.ranking.length!==0&&p.ranking.length!==inventory.size)||
      (!p.ranking.length&&p.candidate!=="abstain")||(p.candidate!=="abstain"&&p.ranking[0]!==p.candidate))
     throw Error("Invalid locked prediction");
   return {id:r.id,expected,candidate:p.candidate,top3:p.ranking.slice(0,3)};
 });
 return {metrics:summarizeFrozenPredictions(observations),observations};
}
export function runFrozenSemanticEvaluation(){
 const manifest=buildSemanticDiversityManifest();
 const rows=buildSemanticDiversityCorpus();
 const testRows=rows.filter(r=>r.split==="test");
 assertFrozenEvaluationInputs(manifest,testRows);
 // Class inventory comes only from training labels. The predictor factory
 // verifies all learned model hashes before any frozen question is scored.
 const classes=[...new Set(rows.filter(r=>r.split==="train").map(r=>r.target.operation??"abstain"))];
 const predictors=createLockedSemanticCandidates();
 const candidates=protocol.candidates.map(({id})=>{
   const result=scoreFrozenCandidate(testRows,predictors[id],classes);
   return {id,...result,screen:assessFrozenResearchScreen(id,result.metrics)};
 });
 return {schema:"financeos-semantic-frozen-evaluation-v1",protocolSha256:expectedProtocolSha256,
   datasetSha256:protocol.datasetSha256,testSha256:protocol.testSha256,lockedModelHashes,
   testEvaluated:true,syntheticOnly:true,independentlyCollected:false,independentReview:false,
   trainingApproved:false,confidenceCalibrated:false,selectedForDeployment:null,executionAuthorized:false,deployable:false,
   testRows:testRows.length,candidates};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const args=process.argv.slice(2);
 if(args.length!==1||args[0]!=="--locked-frozen-test-v1"){
   console.error("Usage: node scripts/evaluate-ai-semantic-frozen-test.mjs --locked-frozen-test-v1");process.exitCode=2;
 }else console.log(JSON.stringify(runFrozenSemanticEvaluation(),null,2));
}
