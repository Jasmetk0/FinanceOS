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
type Progress={completed:number;total:number;round:number;model:string};
export async function runBrowserExperiment(models:InstalledModel[],repeats:number,variant:PromptVariant,manifest:Manifest,signal:AbortSignal,onProgress:(p:Progress)=>void,fetcher:typeof fetch=fetch){
 const plan=browserExperimentPlan(models,repeats);
 if(!variants.includes(variant)||!manifest.cases.length)throw Error("Invalid experiment");
 const bundles:StudioBundle[]=[],total=plan.length*manifest.cases.length;
 let completed=0;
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
 for(const {round,model} of plan){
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
 }
 check();
 return bundles;
}
