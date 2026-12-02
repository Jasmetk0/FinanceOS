/** Latest request wins; abort is a resource optimization, not the commit guard. */
export function createIssuerRefreshGate(){
 let current:AbortController|null=null;
 return {
   begin(parent?:AbortSignal){
     current?.abort();
     const controller=new AbortController();
     current=controller;
     const signal=parent?AbortSignal.any([parent,controller.signal]):controller.signal;
     return {signal,isCurrent:()=>current===controller&&!signal.aborted};
   },
   cancel(){current?.abort();current=null;},
 };
}

/** Preserve invocation order even when a write fails. A superseded queued
 * write is skipped before opening its storage transaction. */
export function createIssuerWriteQueue(){
 let tail:Promise<unknown>=Promise.resolve();
 return {
   enqueue(write:()=>Promise<void>,isCurrent:()=>boolean){
     const result=tail.then(async()=>{if(isCurrent())await write();});
     tail=result.catch(()=>undefined);
     return result;
   },
 };
}
