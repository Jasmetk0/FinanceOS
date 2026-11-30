import type {InvestmentPlanSnapshot,SavedInvestmentPlan} from "./investment-plan-snapshot.ts";

export type AutosaveState={status:"off"|"ready"|"saving"|"blocked";message:string};
export const AUTOSAVE_OFF:AutosaveState={status:"off",message:"Automatické ukládání vypnuto."};
type Save=(snapshot:InvestmentPlanSnapshot,revision:string)=>Promise<SavedInvestmentPlan>;
const equal=(a:InvestmentPlanSnapshot|null,b:InvestmentPlanSnapshot|null)=>JSON.stringify(a)===JSON.stringify(b);

/** A session-only writer. Never sends a startup snapshot. No silent retries,
 * no overwriting newer revisions, at most one request in flight. */
export function createPlanAutosave(read:()=>InvestmentPlanSnapshot,save:Save){
  let state=AUTOSAVE_OFF;
  let saved:SavedInvestmentPlan|null=null;
  let pending=false,paused=false;
  const listeners=new Set<()=>void>();
  function publish(status:AutosaveState["status"],message:string){
    state={status,message};for(const listener of listeners)listener();
  }
  function enable(remote:SavedInvestmentPlan){
    if(state.status==="saving"||state.status==="ready")return false;
    try{
      if(!remote.revision||!remote.snapshot||!equal(read(),remote.snapshot))
        throw Error("Nejprve sjednoť aktuální plány s databázovou kopií.");
      saved=remote;pending=false;paused=false;
      publish("ready","Automatické ukládání aktivní v této relaci.");
      return true;
    }catch(error){publish("blocked",error instanceof Error?error.message:String(error));return false;}
  }
  function pause(message:string){
    paused=true;pending=false;
    if(state.status==="saving"){publish("saving",message+" Probíhající zápis se dokončuje.");return;}
    saved=null;publish("blocked",message);
  }
  function stop(){
    if(state.status==="saving")return false;
    saved=null;pending=false;paused=false;publish("off",AUTOSAVE_OFF.message);return true;
  }
  async function flush(){
    if(state.status!=="ready"||!saved?.revision||paused)return;
    try{
      const snapshot=read();
      if(equal(snapshot,saved.snapshot))return;
      publish("saving","Ukládám změny do databáze…");
      const result=await save(snapshot,saved.revision);
      if(!result.revision||!equal(result.snapshot,snapshot))throw Error("Server nepotvrdil přesnou uloženou kopii.");
      saved=result;
      if(paused){saved=null;publish("blocked","Automatické ukládání pozastaveno; načti stav databáze.");return;}
      publish("ready","Změny uloženy do databáze.");
      if(pending){pending=false;void flush();}
    }catch(error){saved=null;pending=false;paused=true;publish("blocked",error instanceof Error?error.message:String(error));}
  }
  function changed(){
    if(state.status==="saving"&&!paused){pending=true;return;}
    if(state.status==="ready")void flush();
  }
  return {getState:()=>state,subscribe:(listener:()=>void)=>{listeners.add(listener);return ()=>{listeners.delete(listener);}},enable,stop,pause,changed};
}
