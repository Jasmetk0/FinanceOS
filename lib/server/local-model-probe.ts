// Deliberately fixed loopback endpoint. No user-supplied URL, credentials,
// financial dataset, tools, automatic model pull or cloud fallback.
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
export async function probeLocalModel(model:string,fetcher:typeof fetch=fetch,signal?:AbortSignal){
 if(parseLocalModelName(model)!==model)throw Error("Invalid local model name");
 const deadline=AbortSignal.timeout(90000);
 const response=await fetcher(ENDPOINT,{
   method:"POST",headers:{"Content-Type":"application/json"},redirect:"error",cache:"no-store",
   signal:signal?AbortSignal.any([signal,deadline]):deadline,
   body:JSON.stringify({model,stream:false,think:false,keep_alive:0,
     messages:[{role:"user",content:PROBE_PROMPT}],options:{temperature:0,num_predict:128,num_ctx:2048}}),
 });
 if(!response.ok){void response.body?.cancel().catch(()=>{});throw Error("Local model request failed");}
 const raw=await boundedJson(response);
 if(!raw||typeof raw!=="object")throw Error("Invalid model response");
 const r=raw as Record<string,unknown>;
 const m=r.message as Record<string,unknown>|null;
 if(r.done!==true||r.done_reason!=="stop"||r.model!==model||!m||m.role!=="assistant"||
   typeof m.content!=="string"||!m.content.trim()||m.content.length>4096||
   (Array.isArray(m.tool_calls)&&m.tool_calls.length>0))throw Error("Incomplete or invalid model response");
 return {schema:"financeos-local-model-probe-v1" as const,model,answer:m.content.trim()};
}
