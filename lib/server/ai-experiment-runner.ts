import {randomUUID} from "node:crypto";
import {inventoryModelName,type InstalledModel} from "../shared/ai-model-inventory.ts";
import {evaluationCases} from "../shared/ai-evaluation-cases.ts";
import {isPromptVariant,promptExperimentIdentity} from "./ai-prompt-experiments.ts";
import {readModelInventory} from "./ai-model-inventory.ts";
import {runBenchmarkCase,BenchmarkModelChanged} from "./ai-benchmark-case.ts";
import {assembleEvaluationReport,evaluationFingerprint} from "./ai-evaluation.ts";
import {prepareStudioBundle,type StudioBundle} from "./ai-evaluation-studio.ts";
import {SELECTION_POLICY} from "./ai-model-selection.ts";
export const EXPERIMENT_SCHEMA="financeos-model-experiment-v1";
export function parseExperimentRequest(raw:unknown){
 if(!raw||typeof raw!=="object"||Array.isArray(raw))return null;
 const r=raw as Record<string,unknown>,p=SELECTION_POLICY;
 if(Object.keys(r).length!==4||!Object.hasOwn(r,"models")||!Object.hasOwn(r,"repeats")||!Object.hasOwn(r,"variant")||!Object.hasOwn(r,"confirmed")||
   r.confirmed!==true||!Array.isArray(r.models)||r.models.length<p.minCandidates||r.models.length>p.maxCandidates||
   !r.models.every(inventoryModelName)||new Set(r.models).size!==r.models.length||
   typeof r.repeats!=="number"||!Number.isInteger(r.repeats)||r.repeats<p.minRuns||r.repeats>p.maxRuns||!isPromptVariant(r.variant))return null;
 return {models:r.models.slice() as string[],repeats:r.repeats,variant:r.variant};
}
type Progress={completedCases:number;totalCases:number;round:number;model:string;caseId:string};
const cancelled=(signal?:AbortSignal)=>{if(signal?.aborted)throw Error("Experiment cancelled");};
function verifyPinned(pinned:InstalledModel[],current:InstalledModel[]){
 if(pinned.some(m=>!current.some(c=>c.name===m.name&&c.digest===m.digest&&c.sizeBytes===m.sizeBytes)))throw new BenchmarkModelChanged();
}
/** Explicit CLI only. Sequential fixed fictional cases, no ledger access,
 * no model pulling, no semantic verdicts. Return only a complete experiment.
 * Digest checks are observations, not proof of immutable inference or offline execution.
 */
export async function runModelExperiment(raw:unknown,fetcher:typeof fetch=fetch,signal?:AbortSignal,onProgress?:(p:Progress)=>void){
 const request=parseExperimentRequest(raw);if(!request)throw Error("Invalid experiment request");
 cancelled(signal);
 const inventory=await readModelInventory(fetcher,signal);
 const pinned=request.models.map(name=>{
   const model=inventory.models.find(m=>m.name===name);
   if(!model)throw Error("Requested model is not installed");
   return model;
 });
 if(new Set(pinned.map(m=>m.digest.replace(/^sha256:/,""))).size!==pinned.length)throw Error("Model aliases share a digest");
 const cases=evaluationCases(),prompt=promptExperimentIdentity(request.variant),fingerprint=evaluationFingerprint();
 const totalCases=cases.length*pinned.length*request.repeats,startedAt=new Date().toISOString();
 const runs:{file:string;round:number;model:string;declaredDigest:string;reportHash:string;validResponses:number;caseCount:number}[]=[];
 const bundles:StudioBundle[]=[];
 let completedCases=0;
 for(let round=0;round<request.repeats;round++){
   // Rotate starting candidate by repetition; not a fully balanced design.
   for(let offset=0;offset<pinned.length;offset++){
     const model=pinned[(round+offset)%pinned.length],results=[];
     for(const c of cases){
       cancelled(signal);
       const result=await runBenchmarkCase({model:model.name,digest:model.digest,variant:request.variant,c},fetcher,signal);
       results.push(result.result);
       completedCases++;
       onProgress?.({completedCases,totalCases,round:round+1,model:model.name,caseId:c.id});
     }
     cancelled(signal);
     verifyPinned(pinned,(await readModelInventory(fetcher,signal)).models);
     const report=assembleEvaluationReport(model.name,request.variant,results);
     const {bundle,summary}=prepareStudioBundle({action:"prepare",report,modelDigest:model.digest});
     bundles.push(bundle);
     runs.push({file:"run-"+String(runs.length+1).padStart(3,"0")+".json",round:round+1,model:model.name,declaredDigest:model.digest,reportHash:summary.reportHash,validResponses:summary.validResponses,caseCount:summary.caseCount});
   }
 }
 cancelled(signal);
 verifyPinned(pinned,(await readModelInventory(fetcher,signal)).models);
 cancelled(signal);
 const distinctReportHashes=new Set(runs.map(r=>r.reportHash)).size===runs.length;
 return {manifest:{schema:EXPERIMENT_SCHEMA,experimentId:randomUUID(),syntheticOnly:true,startedAt,finishedAt:new Date().toISOString(),
   suite:bundles[0].report.suite,fingerprint,prompt,models:pinned,repeats:request.repeats,orderPolicy:"rotate-start-per-round-v1",
   completedCases,totalCases,distinctReportHashes,runs,limitations:["All valid answers require manual semantic review; technical failures remain failures.",
   "Distinct report hashes do not authenticate independent runs; identical hashes cannot be used in selection.",
   "Inventory observations are not immutable model provenance; no offline execution guarantee.",
   "No authenticated hardware/runtime identity, no comparable latency guarantee, no automatic model selection or promotion.",
   "Do not run other local inference concurrently; process isolation is not enforced."]},bundles};
}
