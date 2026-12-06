// Research-only operation classification corpus. Labels are hypotheses
// about intended operation, not a sufficient semantic plan: no extracted
// ticker, date range, operand order, authorization or evidence validity.
import {createHash} from "node:crypto";
import {pathToFileURL} from "node:url";
import {authoredSemanticEntries} from "../training/semantic-operation-seeds.mjs";
import {rejectionFamilies} from "../training/semantic-rejection-seeds.mjs";
import {structuredBenchmarkCases} from "./build-ai-structured-benchmark.mjs";
import {structuredChallengeCases} from "./build-ai-structured-challenge.mjs";
import {structuredStressCases} from "./build-ai-structured-stress.mjs";
import {unifiedBenchmarkCases} from "./build-ai-unified-benchmark.mjs";
import * as challenge from "./build-ai-unified-challenge.mjs";
import {conversationBenchmarkCases} from "./build-ai-conversation-benchmark.mjs";

const hash=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
export const normalizeSemanticQuestion=q=>q.normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^a-z0-9]+/gu," ").trim();
const splits=["train","validation","test"];
// The evaluation sources are used ONLY for exclusion checks, not labels.
export function evaluationQuestions(){
 const unifiedChallenge=challenge.unifiedChallengeCases();
 return [...structuredBenchmarkCases(),...structuredChallengeCases(),...structuredStressCases(),...unifiedBenchmarkCases(),...unifiedChallenge,
   ...conversationBenchmarkCases().flatMap(c=>c.turns)].map(c=>c.question);
}
export function buildSemanticOperationCorpus(){
 const excluded=new Set(evaluationQuestions().map(normalizeSemanticQuestion));
 const seen=new Set(),families=new Map(),rows=[];
 function append(row){
   const key=normalizeSemanticQuestion(row.question);
   if(!key||seen.has(key)||excluded.has(key))throw Error("Duplicate or evaluation-overlapping semantic question: "+row.id);
   if(families.has(row.family)&&families.get(row.family)!==row.split)throw Error("Cross-split semantic family: "+row.family);
   families.set(row.family,row.split);
   seen.add(key);rows.push(row);
 }
 const entries=authoredSemanticEntries();
 if(entries.length!==33||new Set(entries.map(e=>e[0])).size!==33)throw Error("Invalid operation inventory");
 for(const [operation,scope,...groups] of entries){
   if(groups.length!==3||groups.some(g=>g.length!==2))throw Error("Invalid positive seed family");
   for(const [i,group] of groups.entries()){
     const split=splits[i],family=operation+"-"+split;
     for(const [j,question] of group.entries())append({id:family+"-"+(j+1),family,split,question,target:{kind:"operation-candidate",operation,scope}});
   }
 }
 for(const [family,split,questions] of rejectionFamilies){
   if(!splits.includes(split)||questions.length!==3)throw Error("Invalid rejection family");
   for(const [i,question] of questions.entries())append({id:family+"-"+(i+1),family,split,question,target:{kind:"abstain",operation:null,scope:null}});
 }
 return rows;
}
export function buildSemanticOperationManifest(){
 const rows=buildSemanticOperationCorpus();
 return {schema:"financeos-semantic-operation-corpus-v1",syntheticOnly:true,independentReview:false,trainingApproved:false,
   deployable:false,executionAuthorized:false,semanticPlanComplete:false,
   datasetSha256:hash(rows),total:rows.length,operationCount:33,classCount:34,
   exclusion:{normalizedExactQuestionOnly:true,semanticDeduplicationVerified:false,source:"253 frozen cases and 25 conversation turns"},
   splits:Object.fromEntries(splits.map(split=>{
     const items=rows.filter(r=>r.split===split);
     return [split,{rows:items.length,operationCandidates:items.filter(r=>r.target.kind==="operation-candidate").length,
       abstentions:items.filter(r=>r.target.kind==="abstain").length,families:new Set(items.map(r=>r.family)).size,sha256:hash(items)}];
   }))};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [mode,flag,...rest]=process.argv.slice(2);
 if(flag!=="--synthetic-research-only"||rest.length||![...splits,"manifest"].includes(mode)){
   console.error("Usage: node scripts/export-ai-semantic-operation-corpus.mjs train|validation|test|manifest --synthetic-research-only");process.exitCode=2;
 }else if(mode==="manifest")console.log(JSON.stringify(buildSemanticOperationManifest(),null,2));
 else for(const row of buildSemanticOperationCorpus().filter(r=>r.split===mode))console.log(JSON.stringify(row));
}
