import type {RiskJob,RiskJobKind,RiskJobResult,RiskReply} from "./risk-jobs.ts";
type Port=Pick<Worker,"onmessage"|"onmessageerror"|"onerror"|"postMessage"|"terminate">;
let active:Port|null=null;
export const RISK_CANCELLED="Výpočet byl zrušen.";
/** One active job per browser module, no synchronous fallback. A fresh
 * worker per job isolates memory and permits immediate termination.
 * Late messages and errors cannot settle a newer job. */
export function createRiskWorkerClient(factory:()=>Port){
 let cancelCurrent:(()=>void)|null=null;
 function run<K extends RiskJobKind>(job:RiskJob<K>):Promise<RiskJobResult<K>>{
   if(active)return Promise.reject(new Error("Jiný výpočet již běží. Dokonči ho nebo zruš."));
   return new Promise((resolve,reject)=>{
     let worker:Port;
     try{worker=factory();}catch(e){reject(e);return;}
     active=worker;
     let settled=false;
     let timeout:ReturnType<typeof setTimeout>;
     function finish(error:Error|null,result?:RiskJobResult<K>){
       if(settled)return;
       settled=true;
       clearTimeout(timeout);
       worker.onmessage=null;worker.onerror=null;worker.onmessageerror=null;
       try{worker.terminate();}finally{if(active===worker)active=null;cancelCurrent=null;}
       if(error)reject(error);else resolve(result!);
     }
     cancelCurrent=()=>finish(new Error(RISK_CANCELLED));
     timeout=setTimeout(()=>finish(new Error("Výpočet překročil časový limit 180 sekund.")),180000);
     worker.onmessage=(event:MessageEvent<RiskReply>)=>{
       const reply=event.data;
       if(reply?.ok===true&&reply.result&&typeof reply.result==="object")finish(null,reply.result as RiskJobResult<K>);
       else finish(new Error(reply?.ok===false&&typeof reply.error==="string"?reply.error:"Neplatná odpověď výpočetního workeru."));
     };
     worker.onerror=event=>{event.preventDefault();finish(new Error(event.message||"Výpočetní worker se nepodařilo spustit."));};
     worker.onmessageerror=()=>finish(new Error("Výsledek výpočtu nelze načíst."));
     try{worker.postMessage(job);}catch(e){finish(e instanceof Error?e:new Error(String(e)));}
   });
 }
 return {run,cancel:()=>cancelCurrent?.()};
}
