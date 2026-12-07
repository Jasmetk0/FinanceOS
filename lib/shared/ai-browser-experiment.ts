import type {InstalledModel} from "./ai-model-inventory.ts";
import type {benchmarkManifest,runBenchmarkCase} from "../server/ai-benchmark-case.ts";
import type {PromptVariant} from "../server/ai-prompt-experiments.ts";
import type {StudioBundle} from "../server/ai-evaluation-studio.ts";
import {parseModelInventory} from "./ai-model-inventory.ts";
export type Manifest=ReturnType<typeof benchmarkManifest>;
type Response=Awaited<ReturnType<typeof runBenchmarkCase>>;
export type Case=Response["result"];
export type Run={model:InstalledModel;variant:PromptVariant;rows:Case[];complete:boolean};
export const variants:PromptVariant[]=["baseline","evidence-first","verification-first"];
export function parseRow(raw:unknown,manifest:Manifest,index:number,model:InstalledModel,variant:PromptVariant):Case{
 const expected=manifest.cases[index];
 if(!raw||typeof raw!=="object")throw Error("Invalid response");
 const r=raw as Response;
 if(r.suite!==manifest.suite||r.fingerprint!==manifest.fingerprint||r.model!==model.name||r.digest!==model.digest||r.prompt?.id!==variant||JSON.stringify(r.prompt)!==JSON.stringify(manifest.prompts.find(p=>p.id===variant)))throw Error("Invalid identity");
 const c=r.result;
 if(!c||c.id!==expected.id||c.topic!==expected.topic||!Number.isSafeInteger(c.latencyMs)||c.latencyMs<0||c.semanticReview!=="pending"||
 !(c.transport==="valid"&&typeof c.summary==="string"&&c.summary.trim()&&c.summary.length<=1200||c.transport==="invalid"&&c.summary===null)||
 JSON.stringify(c.rubric)!==JSON.stringify(expected.rubric)||JSON.stringify(c.critical)!==JSON.stringify(expected.critical)||!Array.isArray(c.markers)||c.markers.length!==expected.markers.length||
 !c.markers.every((m,i)=>m.label===expected.markers[i].label&&m.value===expected.markers[i].value&&m.unit===expected.markers[i].unit&&typeof m.present==="boolean"&&(c.transport==="valid"||!m.present)))throw Error("Invalid result");
 return c;
}
export function stats(run:Run){
 const valid=run.rows.filter(c=>c.transport==="valid");
 const markers=run.rows.flatMap(c=>c.markers);
 const times=valid.map(c=>c.latencyMs).sort((a,b)=>a-b),mid=Math.floor(times.length/2);
 return {valid:valid.length,present:markers.filter(m=>m.present).length,total:markers.length,median:times.length?(times.length%2?times[mid]:(times[mid-1]+times[mid])/2):null};
}

export function browserExperimentPlan(models:InstalledModel[],repeats:number){
 if(models.length<2||models.length>6||!Number.isInteger(repeats)||repeats<2||repeats>5||
 new Set(models.map(m=>m.name)).size!==models.length||new Set(models.map(m=>m.digest.replace(/^sha256:/,""))).size!==models.length)throw Error("Invalid experiment plan");
 return Array.from({length:repeats},(_,round)=>models.map((_,offset)=>({round:round+1,model:models[(round+offset)%models.length]}))).flat();
}
export function reportSource(run:Run,manifest:Manifest){
 const s=stats(run);
 return {modelDigest:run.model.digest,report:{suite:manifest.suite,fingerprint:manifest.fingerprint,prompt:manifest.prompts.find(p=>p.id===run.variant)!,model:run.model.name,syntheticOnly:true as const,caseCount:run.rows.length,validResponses:s.valid,numericMarkers:{present:s.present,total:s.total},semanticReview:"required" as const,results:run.rows}};
}
export const CHECKPOINT_SCHEMA="financeos-browser-experiment-checkpoint-v1" as const;
export const MAX_CHECKPOINT_BYTES=4*1024*1024;
export type ExperimentCheckpoint={schema:typeof CHECKPOINT_SCHEMA;suite:string;fingerprint:string;models:InstalledModel[];repeats:number;variant:PromptVariant;bundles:StudioBundle[]};
export function experimentCheckpoint(models:InstalledModel[],repeats:number,variant:PromptVariant,manifest:Manifest,bundles:StudioBundle[]):ExperimentCheckpoint{
 return {schema:CHECKPOINT_SCHEMA,suite:manifest.suite,fingerprint:manifest.fingerprint,models,repeats,variant,bundles:[...bundles]};
}
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const keys=(v:Record<string,unknown>,expected:string[])=>Object.keys(v).length===expected.length&&expected.every(k=>Object.hasOwn(v,k));
export function parseExperimentCheckpoint(raw:unknown,manifest:Manifest):ExperimentCheckpoint{
 if(!record(raw)||!keys(raw,["schema","suite","fingerprint","models","repeats","variant","bundles"])||raw.schema!==CHECKPOINT_SCHEMA||raw.suite!==manifest.suite||raw.fingerprint!==manifest.fingerprint||
 typeof raw.repeats!=="number"||typeof raw.variant!=="string"||!variants.includes(raw.variant as PromptVariant)||!Array.isArray(raw.bundles)||
 new TextEncoder().encode(JSON.stringify(raw)).length>MAX_CHECKPOINT_BYTES)throw Error("Invalid checkpoint");
 const inventory=parseModelInventory({schema:"financeos-model-inventory-v1",models:raw.models,excludedCount:0});
 if(!inventory)throw Error("Invalid checkpoint models");
 const plan=browserExperimentPlan(inventory.models,raw.repeats);
 if(raw.bundles.length>plan.length)throw Error("Too many completed runs");
 const variant=raw.variant as PromptVariant;
 const bundles=raw.bundles.map((b,i)=>{
   const model=plan[i].model;
   if(!record(b)||!keys(b,["schema","modelDigest","report","review"])||b.schema!=="financeos-evaluation-studio-v1"||b.modelDigest!==model.digest||!record(b.report)||!record(b.review)||!Array.isArray(b.report.results)||b.report.results.length!==manifest.cases.length||
   b.report.model!==model.name||b.report.suite!==manifest.suite||b.report.fingerprint!==manifest.fingerprint||JSON.stringify(b.report.prompt)!==JSON.stringify(manifest.prompts.find(p=>p.id===variant))||
   b.review.schema!=="financeos-eval-review-v1"||typeof b.review.reportHash!=="string"||!/^[a-f0-9]{64}$/.test(b.review.reportHash)||!Array.isArray(b.review.cases)||b.review.cases.length!==manifest.cases.length)throw Error("Invalid checkpoint run");
   const prompt=b.report.prompt;
   const rows=b.report.results.map((result,j)=>parseRow({suite:manifest.suite,fingerprint:manifest.fingerprint,model:model.name,digest:model.digest,prompt,result},manifest,j,model,variant));
   if(b.review.cases.some((c,j)=>!record(c)||!keys(c,["id","verdict"])||c.id!==rows[j].id||c.verdict!==(rows[j].transport==="invalid"?"technical-failure":"pending")))throw Error("Checkpoint must contain original reviews");
   if(JSON.stringify(b.report)!==JSON.stringify(reportSource({model,variant,rows,complete:true},manifest).report))throw Error("Invalid checkpoint report");
   return b as unknown as StudioBundle;
 });
 return experimentCheckpoint(inventory.models,raw.repeats,variant,manifest,bundles);
}
export async function validateExperimentCheckpoint(raw:unknown,manifest:Manifest,signal:AbortSignal,fetcher:typeof fetch=fetch){
 const checkpoint=parseExperimentCheckpoint(raw,manifest);
 for(const bundle of checkpoint.bundles){
   if(signal.aborted)throw Error("Cancelled");
   const response=await fetcher("/api/analyst/evaluation-studio",{method:"POST",cache:"no-store",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"validate",bundle}),signal});
   if(!response.ok)throw Error("Invalid saved bundle");
   const data=await response.json();
   if(signal.aborted||JSON.stringify(data?.bundle)!==JSON.stringify(bundle))throw Error("Invalid saved bundle");
 }
 return checkpoint;
}
type Progress={completed:number;total:number;round:number;model:string};
export async function runBrowserExperiment(models:InstalledModel[],repeats:number,variant:PromptVariant,manifest:Manifest,signal:AbortSignal,onProgress:(p:Progress)=>void,fetcher:typeof fetch=fetch,resume?:ExperimentCheckpoint,onCheckpoint?:(checkpoint:ExperimentCheckpoint)=>void){
 const plan=browserExperimentPlan(models,repeats);
 if(!variants.includes(variant)||!manifest.cases.length)throw Error("Invalid experiment");
 const saved=resume?await validateExperimentCheckpoint(resume,manifest,signal,fetcher):null;
 if(saved&&(JSON.stringify(saved.models)!==JSON.stringify(models)||saved.repeats!==repeats||saved.variant!==variant))throw Error("Checkpoint plan changed");
 const bundles:StudioBundle[]=saved?[...saved.bundles]:[],total=plan.length*manifest.cases.length;
 let completed=bundles.length*manifest.cases.length;
 const check=()=>{if(signal.aborted)throw Error("Cancelled");};
 const verify=async()=>{
   check();
   const response=await fetcher("/api/analyst/models",{cache:"no-store",signal});
   if(!response.ok)throw Error("Inventory unavailable");
   const inventory=parseModelInventory(await response.json());
   if(!inventory||models.some(m=>!inventory.models.some(n=>n.name===m.name&&n.digest===m.digest&&n.sizeBytes===m.sizeBytes)))throw Error("Inventory changed");
   check();
 };
 const post=async(path:string,data:unknown)=>{
   check();
   const response=await fetcher(path,{method:"POST",cache:"no-store",headers:{"Content-Type":"application/json"},body:JSON.stringify(data),signal});
   if(!response.ok)throw Error("Experiment request failed");
   const raw:unknown=await response.json();check();return raw;
 };
 await verify();
 for(const {round,model} of plan.slice(bundles.length)){
   const rows:Case[]=[];
   for(let i=0;i<manifest.cases.length;i++){
     rows.push(parseRow(await post("/api/analyst/benchmark",{model:model.name,digest:model.digest,variant,caseId:manifest.cases[i].id,confirmed:true}),manifest,i,model,variant));
     onProgress({completed:++completed,total,round,model:model.name});
   }
   await verify();
   const source=reportSource({model,variant,rows,complete:true},manifest);
   const raw=await post("/api/analyst/evaluation-studio",{action:"prepare",...source}) as {bundle?:StudioBundle};
   const b=raw?.bundle;
   if(!b||b.schema!=="financeos-evaluation-studio-v1"||b.modelDigest!==model.digest||JSON.stringify(b.report)!==JSON.stringify(source.report)||b.review?.schema!=="financeos-eval-review-v1"||!/^[a-f0-9]{64}$/.test(b.review.reportHash)||!Array.isArray(b.review.cases)||b.review.cases.length!==rows.length||b.review.cases.some((c,i)=>c.id!==rows[i].id||c.verdict!==(rows[i].transport==="invalid"?"technical-failure":"pending")))throw Error("Invalid prepared bundle");
   bundles.push(b);
   onCheckpoint?.(experimentCheckpoint(models,repeats,variant,manifest,bundles));
 }
 check();
 return bundles;
}
