import type {RiskJob,RiskJobKind,RiskJobResult,RiskReply} from "./risk-jobs.ts";
type Port=Pick<Worker,"onmessage"|"onmessageerror"|"onerror"|"postMessage"|"terminate">;
let active:symbol|null=null;
export const RISK_CANCELLED="Výpočet byl zrušen.";
export function riskWorkerCount(jobs:number,hardware:number){
 const cores=Number.isFinite(hardware)&&hardware>=1?Math.floor(hardware):2;
 return Math.max(1,Math.min(jobs,4,Math.max(1,cores-1)));
}
/** One active calculation group per browser module. Independent complete
 * jobs may run concurrently, but results retain the original input order.
 * No splitting or merging of Monte Carlo percentiles or RNG streams. */
export function createRiskWorkerClient(factory:()=>Port){
 let cancelCurrent:(()=>void)|null=null;
 function runBatch<K extends RiskJobKind>(jobs:readonly RiskJob<K>[],limit:number):Promise<RiskJobResult<K>[]>{
   if(active)return Promise.reject(new Error("Jiný výpočet již běží. Dokonči ho nebo zruš."));
   if(!jobs.length||jobs.length>4||!Number.isInteger(limit)||limit<1||limit>4)
     return Promise.reject(new Error("Neplatný počet výpočetních úloh."));
   return new Promise((resolve,reject)=>{
     const token=Symbol(),ports=new Set<Port>(),results:RiskJobResult<K>[]=new Array(jobs.length);
     active=token;
     let settled=false,next=0,completed=0;
     function close(port:Port){
       ports.delete(port);
       port.onmessage=null;port.onerror=null;port.onmessageerror=null;
       try{port.terminate();}catch{/* A broken worker must not retain the slot. */}
     }
     function finish(error:Error|null){
       if(settled)return;
       settled=true;clearTimeout(timeout);
       for(const port of [...ports])close(port);
       if(active===token)active=null;
       cancelCurrent=null;
       if(error)reject(error);else resolve(results);
     }
     cancelCurrent=()=>finish(new Error(RISK_CANCELLED));
     const timeout=setTimeout(()=>finish(new Error("Výpočet překročil časový limit 180 sekund.")),180000);
     function pump(){
       while(!settled&&ports.size<limit&&next<jobs.length){
         const index=next++;
         try{
           const port=factory();ports.add(port);
           port.onmessage=(event:MessageEvent<RiskReply>)=>{
             if(settled||!ports.has(port))return;
             const reply=event.data;
             if(reply?.ok!==true||!reply.result||typeof reply.result!=="object"){
               finish(new Error(reply?.ok===false&&typeof reply.error==="string"?reply.error:"Neplatná odpověď výpočetního workeru."));return;
             }
             results[index]=reply.result as RiskJobResult<K>;
             close(port);completed++;
             if(completed===jobs.length)finish(null);else pump();
           };
           port.onerror=event=>{if(settled||!ports.has(port))return;event.preventDefault();finish(new Error(event.message||"Výpočetní worker se nepodařilo spustit."));};
           port.onmessageerror=()=>{if(!settled&&ports.has(port))finish(new Error("Výsledek výpočtu nelze načíst."));};
           port.postMessage(jobs[index]);
         }catch(e){finish(e instanceof Error?e:new Error(String(e)));}
       }
     }
     pump();
   });
 }
 function run<K extends RiskJobKind>(job:RiskJob<K>):Promise<RiskJobResult<K>>{
   return runBatch<K>([job],1).then(results=>results[0]);
 }
 return {run,runBatch,cancel:()=>cancelCurrent?.()};
}
