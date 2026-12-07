import {evaluationCases,EVALUATION_SUITE} from "../shared/ai-evaluation-cases.ts";
import {inventoryModelName} from "../shared/ai-model-inventory.ts";
import {isPromptVariant,promptExperimentIdentity,PROMPT_VARIANTS} from "./ai-prompt-experiments.ts";
import {evaluationFingerprint,evaluateSyntheticCase} from "./ai-evaluation.ts";
import {readModelInventory} from "./ai-model-inventory.ts";
export function parseBenchmarkRequest(raw:unknown){
 if(!raw||typeof raw!=="object"||Array.isArray(raw))return null;
 const r=raw as Record<string,unknown>;
 if(Object.keys(r).length!==5||r.confirmed!==true||!inventoryModelName(r.model)||typeof r.digest!=="string"||!/^(?:sha256:)?[a-f0-9]{64}$/.test(r.digest)||!isPromptVariant(r.variant)||typeof r.caseId!=="string")return null;
 const c=evaluationCases().find(c=>c.id===r.caseId);if(!c)return null;
 return {model:r.model,digest:r.digest,variant:r.variant,c};
}
export class BenchmarkModelChanged extends Error{}
export async function runBenchmarkCase(request:NonNullable<ReturnType<typeof parseBenchmarkRequest>>,fetcher:typeof fetch=fetch,signal?:AbortSignal){
 const inventory=await readModelInventory(fetcher,signal);
 if(!inventory.models.some(m=>m.name===request.model&&m.digest===request.digest))throw new BenchmarkModelChanged();
 const result=await evaluateSyntheticCase(request.model,request.c,fetcher,signal,request.variant);
 return {suite:EVALUATION_SUITE,fingerprint:evaluationFingerprint(),prompt:promptExperimentIdentity(request.variant),model:request.model,digest:request.digest,result};
}
export function benchmarkManifest(){
 return {suite:EVALUATION_SUITE,fingerprint:evaluationFingerprint(),prompts:PROMPT_VARIANTS.map(promptExperimentIdentity),cases:evaluationCases().map(c=>({id:c.id,topic:c.handoff.question.id,markers:c.markers,rubric:c.rubric,critical:c.critical,handoff:c.handoff}))};
}
