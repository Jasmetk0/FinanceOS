// Deliberately fixed loopback endpoint. No user-supplied URL, credentials,
// arbitrary financial dataset, tools, automatic model pull or cloud fallback.
import type {buildLocalQuestionHandoff} from "../shared/local-analysis.ts";
import {screenApprovedModelNumericContext,UnsupportedModelNumberError} from "../shared/local-model-numeric-screen.ts";
const ENDPOINT="http://127.0.0.1:11434/api/chat";
const MAX_BYTES=64*1024;
export const PROBE_PROMPT="Fiktivní příklad: cílová částka je 100 Kč, naspořeno je 40 Kč. Kolik chybí? Odpověz jednou krátkou větou česky.";
export function parseLocalModelName(value:string|undefined){
 const name=value?.trim()??"";
 // Only ordinary local model names; reject known cloud naming forms.
 if(!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}(:[a-zA-Z0-9][a-zA-Z0-9._-]{0,79})?$/.test(name)||/cloud|remote/i.test(name))return null;
 return name;
}
async function boundedJson(response:Response):Promise<unknown>{
 const reader=response.body?.getReader();
 if(!reader)throw Error("Missing model response");
 const decoder=new TextDecoder("utf-8",{fatal:true});
 let size=0,text="";
 try{
   for(;;){
     const {done,value}=await reader.read();
     if(done)break;
     size+=value.byteLength;
     if(size>MAX_BYTES)throw Error("Model response too large");
     text+=decoder.decode(value,{stream:true});
   }
   text+=decoder.decode();
   return JSON.parse(text);
 }finally{
   // Do not wait for a potentially stalled upstream cancellation.
   void reader.cancel().catch(()=>{});
   reader.releaseLock();
 }
}
export const SYNTHETIC_EVIDENCE=[
 {id:"concentration",detail:"Fiktivní portfolio: největší pozice tvoří 40 % kladných evidovaných pozic."},
 {id:"coverage",detail:"Fiktivní portfolio: jeden investiční účet má neúplnou evidenci peněžních toků."},
] as const;
function responseFormat(ids:readonly string[]){return {type:"object",additionalProperties:false,required:["summary","evidenceIds"],
 properties:{summary:{type:"string",minLength:1,maxLength:1200},
 evidenceIds:{type:"array",items:{type:"string",enum:ids},minItems:ids.length,maxItems:ids.length,uniqueItems:true}}};}
const PORTFOLIO_FORMAT=responseFormat(["concentration","coverage"]);
export const PORTFOLIO_PROMPT="Jde výhradně o fiktivní testovací údaje. Vysvětli česky, co lze zjistit o koncentraci a úplnosti evidence. Použij oba podklady, nevymýšlej další čísla ani investiční doporučení. Vrať JSON podle schématu. Podklady: "+JSON.stringify(SYNTHETIC_EVIDENCE)+" Schéma: "+JSON.stringify(PORTFOLIO_FORMAT);
function parseModelAnswer(content:string,ids:readonly string[]){
 const raw:unknown=JSON.parse(content);
 if(!raw||typeof raw!=="object"||Array.isArray(raw))throw Error("Invalid structured model answer");
 const r=raw as Record<string,unknown>;
 if(Object.keys(r).length!==2||typeof r.summary!=="string"||!r.summary.trim()||r.summary.length>1200||
   !Array.isArray(r.evidenceIds)||r.evidenceIds.length!==ids.length||
   new Set(r.evidenceIds).size!==ids.length||!r.evidenceIds.every(id=>typeof id==="string"&&ids.includes(id)))
   throw Error("Invalid structured model answer");
 return {summary:r.summary.trim(),evidenceIds:r.evidenceIds as string[]};
}
export function parseSyntheticModelAnswer(content:string){return parseModelAnswer(content,["concentration","coverage"]);}
async function requestLocalModel(model:string,fetcher:typeof fetch,signal:AbortSignal|undefined,structured:boolean,approved?:{prompt:string;format:ReturnType<typeof responseFormat>}){
 if(parseLocalModelName(model)!==model)throw Error("Invalid local model name");
 const deadline=AbortSignal.timeout(90000);
 const response=await fetcher(ENDPOINT,{
   method:"POST",headers:{"Content-Type":"application/json"},redirect:"error",cache:"no-store",
   signal:signal?AbortSignal.any([signal,deadline]):deadline,
   body:JSON.stringify({model,stream:false,think:false,keep_alive:0,
     messages:[{role:"user",content:approved?.prompt??(structured?PORTFOLIO_PROMPT:PROBE_PROMPT)}],
     ...(structured?{format:approved?.format??PORTFOLIO_FORMAT}:{}),options:{temperature:0,num_predict:structured?512:128,num_ctx:approved?8192:2048}}),
 });
 if(!response.ok){void response.body?.cancel().catch(()=>{});throw Error("Local model request failed");}
 const raw=await boundedJson(response);
 if(!raw||typeof raw!=="object")throw Error("Invalid model response");
 const r=raw as Record<string,unknown>;
 const m=r.message as Record<string,unknown>|null;
 if(r.done!==true||r.done_reason!=="stop"||r.model!==model||!m||m.role!=="assistant"||
   typeof m.content!=="string"||!m.content.trim()||m.content.length>4096||
   (m.tool_calls!==undefined&&(!Array.isArray(m.tool_calls)||m.tool_calls.length>0)))throw Error("Incomplete or invalid model response");
 return m.content.trim();
}
export async function probeLocalModel(model:string,fetcher:typeof fetch=fetch,signal?:AbortSignal){
 return {schema:"financeos-local-model-probe-v1" as const,model,answer:await requestLocalModel(model,fetcher,signal,false)};
}
export async function probeSyntheticPortfolio(model:string,fetcher:typeof fetch=fetch,signal?:AbortSignal){
 const answer=parseSyntheticModelAnswer(await requestLocalModel(model,fetcher,signal,true));
 return {schema:"financeos-synthetic-model-analysis-v1" as const,model,...answer,evidence:SYNTHETIC_EVIDENCE};
}

export function configuredApprovedModel(env:NodeJS.ProcessEnv=process.env){
 if(env.FINANCEOS_PREVIEW==="1"||env.FINANCEOS_LOCAL_MODEL_ENABLED!=="1"||env.FINANCEOS_LOCAL_MODEL_FINANCIAL_DATA!=="1")return null;
 return parseLocalModelName(env.FINANCEOS_LOCAL_MODEL);
}
export async function analyzeApprovedQuestion(model:string,handoff:NonNullable<ReturnType<typeof buildLocalQuestionHandoff>>,fetcher:typeof fetch=fetch,signal?:AbortSignal){
 const ids=handoff.evidence.map(e=>e.id);
 const format=responseFormat(ids);
 // Exact approved JSON is the only financial input; fixed formatting instruction.
 const prompt=JSON.stringify(handoff,null,2)+"\nKaždou větu obsahující číslici doslova převezmi z detailu schváleného podkladu, včetně interpunkce a jednotky. Číselné věty nepřeformulovávej ani nepřepočítávej. Ostatní text je pouze vysvětlení podkladů. Vrať pouze JSON podle schématu: "+JSON.stringify(format);
 const answer=parseModelAnswer(await requestLocalModel(model,fetcher,signal,true,{prompt,format}),ids);
 if(!screenApprovedModelNumericContext(answer.summary,handoff.evidence))throw new UnsupportedModelNumberError();
 return {schema:"financeos-approved-model-analysis-v1" as const,model,...answer};
}
