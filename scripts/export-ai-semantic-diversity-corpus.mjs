// Append-only training expansion. Preserve the v1 dataset and both
// evaluation splits byte-for-byte at the JSON row level.
import {createHash} from "node:crypto";
import {pathToFileURL} from "node:url";
import {buildSemanticOperationCorpus,buildSemanticOperationManifest,normalizeSemanticQuestion,evaluationQuestions} from "./export-ai-semantic-operation-corpus.mjs";
import {authoredSemanticDiversityEntries} from "../training/semantic-diversity-seeds.mjs";
import {diversityRejections} from "../training/semantic-diversity-rejections.mjs";
const hash=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
const baseHash="62284d6fc676a296b3282f8e2f7102ff3d7a0c3b6d356ed73f40b2ddc95b5428";
const frozen={validation:"8578844ee8aea83812b3c340b873e8636906f4b175617f4ce05becb1747f0948",test:"9f309f19ce049777921e06c4a29a1a78c253b5004e378e95e155893b5e1335f2"};
const splits=["train","validation","test"];
export function buildSemanticDiversityCorpus(){
 const rows=buildSemanticOperationCorpus();
 if(hash(rows)!==baseHash)throw Error("Frozen seed corpus changed");
 const excluded=new Set(evaluationQuestions().map(normalizeSemanticQuestion));
 const seen=new Set(rows.map(r=>normalizeSemanticQuestion(r.question)));
 const ids=new Set(rows.map(r=>r.id)),families=new Set(rows.map(r=>r.family));
 const scopeById=new Map(rows.filter(r=>r.target.kind==="operation-candidate").map(r=>[r.target.operation,r.target.scope]));
 function appendFamily(family,questions,target){
   if(families.has(family))throw Error("Duplicate semantic family "+family);
   families.add(family);
   for(const [i,question] of questions.entries()){
     const key=normalizeSemanticQuestion(question),id=family+"-"+(i+1);
     if(!key||seen.has(key)||excluded.has(key)||ids.has(id))throw Error("Duplicate or evaluation-overlapping diversity question: "+id);
     seen.add(key);ids.add(id);
     rows.push({id,family,split:"train",question,target:{...target}});
   }
 }
 const entries=authoredSemanticDiversityEntries();
 if(entries.length!==scopeById.size||new Set(entries.map(e=>e[0])).size!==scopeById.size)throw Error("Invalid diversity inventory");
 for(const [operation,noisy,contrast] of entries){
   const scope=scopeById.get(operation);
   if(!scope||noisy.length!==2||contrast.length!==2)throw Error("Invalid diversity operation "+operation);
   const target={kind:"operation-candidate",operation,scope};
   appendFamily("diversity-"+operation+"-colloquial",noisy,target);
   appendFamily("diversity-"+operation+"-contrast",contrast,target);
 }
 if(diversityRejections.length!==8)throw Error("Invalid diversity rejection inventory");
 for(const [family,questions] of diversityRejections){
   if(questions.length!==4)throw Error("Invalid rejection family "+family);
   appendFamily("diversity-"+family,questions,{kind:"abstain",operation:null,scope:null});
 }
 for(const split of ["validation","test"]){
   if(hash(rows.filter(r=>r.split===split))!==frozen[split])throw Error("Frozen evaluation split changed: "+split);
 }
 return rows;
}
export function buildSemanticDiversityManifest(){
 const rows=buildSemanticDiversityCorpus();
 const prior=buildSemanticOperationManifest();
 return {...prior,schema:"financeos-semantic-operation-corpus-v2",parentDatasetSha256:baseHash,
   datasetSha256:hash(rows),total:rows.length,addedTrainRows:rows.length-prior.total,
   validationFrozen:true,testFrozen:true,
   diversity:{colloquialOrNoisy:66,contrastive:66,hardNegatives:32,
     independentlyReviewed:false,semanticDeduplicationVerified:false},
   splits:Object.fromEntries(splits.map(split=>{
     const items=rows.filter(r=>r.split===split);
     return [split,{rows:items.length,operationCandidates:items.filter(r=>r.target.kind==="operation-candidate").length,
       abstentions:items.filter(r=>r.target.kind==="abstain").length,families:new Set(items.map(r=>r.family)).size,sha256:hash(items)}];
   }))};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [mode,flag,...rest]=process.argv.slice(2);
 if(flag!=="--synthetic-research-only"||rest.length||![...splits,"manifest"].includes(mode)){
   console.error("Usage: node scripts/export-ai-semantic-diversity-corpus.mjs train|validation|test|manifest --synthetic-research-only");process.exitCode=2;
 }else if(mode==="manifest")console.log(JSON.stringify(buildSemanticDiversityManifest(),null,2));
 else for(const row of buildSemanticDiversityCorpus().filter(r=>r.split===mode))console.log(JSON.stringify(row));
}
