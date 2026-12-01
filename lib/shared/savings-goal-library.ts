import {validCalendarDate} from "./time-machine.ts";
import {calculateSavingsGoal,type SavingsGoalInput} from "./savings-goal.ts";
export const SAVINGS_GOALS_KEY="financeos.savings-goals.v1";
export const SAVINGS_GOALS_EVENT="financeos:savings-goals";
export const SAVINGS_GOALS_LIMIT=50;
const EMPTY='{"version":1,"records":[]}';
export type SavingsGoalPriority="high"|"normal"|"low";
export type SavingsGoal=Omit<SavingsGoalInput,"asOf">&{id:string;name:string;priority?:SavingsGoalPriority};
export type SavingsGoalLibrary={version:1;records:SavingsGoal[]};

export function parseSavingsGoals(raw:string):SavingsGoalLibrary{
 if(raw.length>64000)throw new RangeError("Knihovna cílů je příliš velká.");
 const value:unknown=JSON.parse(raw);
 if(!value||typeof value!=="object"||Array.isArray(value))throw new RangeError("Neplatná knihovna cílů.");
 const library=value as SavingsGoalLibrary;
 if(library.version!==1||!Array.isArray(library.records)||library.records.length>SAVINGS_GOALS_LIMIT)
   throw new RangeError("Nepodporovaný formát knihovny cílů.");
 const records=library.records.map(raw=>{
   if(!raw||typeof raw!=="object"||Array.isArray(raw))throw new RangeError("Neplatný cíl.");
   const {id,name,deadline,targetCzk,reservedCzk,monthlyCzk,priority}=raw;
   if(typeof id!=="string"||!/^[a-zA-Z0-9_-]{1,80}$/.test(id)||
      typeof name!=="string"||!name.trim()||name.trim().length>100||
      (priority!==undefined&&priority!=="high"&&priority!=="normal"&&priority!=="low")||
      typeof deadline!=="string"||!calculateSavingsGoal({asOf:"1900-01-01",deadline,targetCzk,reservedCzk,monthlyCzk}))
     throw new RangeError("Neplatné parametry cíle.");
   return {id,name:name.trim(),deadline,targetCzk:Math.round(targetCzk*100)/100,
     reservedCzk:Math.round(reservedCzk*100)/100,monthlyCzk:Math.round(monthlyCzk*100)/100,
     ...(priority&&priority!=="normal"?{priority}:{})};
 });
 if(new Set(records.map(r=>r.id)).size!==records.length)throw new RangeError("Duplicitní identita cíle.");
 return {version:1,records};
}
export function updateSavingsGoal(library:SavingsGoalLibrary,goal:SavingsGoal){
 const index=library.records.findIndex(r=>r.id===goal.id);
 const records=index<0?[...library.records,goal]:library.records.map(r=>r.id===goal.id?goal:r);
 return parseSavingsGoals(JSON.stringify({version:1,records}));
}
/** Compare against the canonical record captured when editing began, not
 * the latest rendered library. Unrelated goal changes are preserved. */
export function assertSavingsGoalUnchanged(library:SavingsGoalLibrary,id:string,expected:SavingsGoal|null){
 const current=parseSavingsGoals(JSON.stringify(library)).records.find(r=>r.id===id)??null;
 const baseline=expected===null?null:parseSavingsGoals(JSON.stringify({version:1,records:[expected]})).records[0];
 if((baseline!==null&&baseline.id!==id)||JSON.stringify(current)!==JSON.stringify(baseline))
   throw new Error("Tento cíl se mezitím změnil nebo byl odstraněn. Otevři jeho aktuální verzi; neuložené údaje si nejprve zkopíruj.");
}
export function updateSavingsGoalIfUnchanged(library:SavingsGoalLibrary,goal:SavingsGoal,expected:SavingsGoal|null){
 assertSavingsGoalUnchanged(library,goal.id,expected);
 return updateSavingsGoal(library,goal);
}
export function removeSavingsGoalIfUnchanged(library:SavingsGoalLibrary,expected:SavingsGoal){
 assertSavingsGoalUnchanged(library,expected.id,expected);
 return removeSavingsGoal(library,expected.id);
}
export function removeSavingsGoal(library:SavingsGoalLibrary,id:string){
 if(!library.records.some(r=>r.id===id))throw new RangeError("Cíl již neexistuje.");
 return parseSavingsGoals(JSON.stringify({version:1,records:library.records.filter(r=>r.id!==id)}));
}
export function readSavingsGoals(){
 if(typeof window==="undefined")return EMPTY;
 try{return window.localStorage.getItem(SAVINGS_GOALS_KEY)??EMPTY;}catch{return "!unavailable";}
}
export function serverSavingsGoals(){return EMPTY;}
export function subscribeSavingsGoals(callback:()=>void){
 const onStorage=(e:StorageEvent)=>{if(e.key===SAVINGS_GOALS_KEY||e.key===null)callback();};
 window.addEventListener("storage",onStorage);window.addEventListener(SAVINGS_GOALS_EVENT,callback);
 return ()=>{window.removeEventListener("storage",onStorage);window.removeEventListener(SAVINGS_GOALS_EVENT,callback);};
}
/** A stale-edit check, not an atomic multi-tab transaction. Never erase
 * malformed storage as a side effect of an ordinary edit. */
export function saveSavingsGoals(expected:string,next:SavingsGoalLibrary){
 const valid=parseSavingsGoals(JSON.stringify(next));
 const actual=readSavingsGoals();
 if(actual!==expected)throw new Error("Cíle se změnily v jiné kartě. Zopakuj akci s aktuálními daty.");
 parseSavingsGoals(actual);
 window.localStorage.setItem(SAVINGS_GOALS_KEY,JSON.stringify(valid));
 window.dispatchEvent(new Event(SAVINGS_GOALS_EVENT));
}

/** Explicit restore may replace a damaged copy after user confirmation. */
export function restoreSavingsGoals(expected:string,next:SavingsGoalLibrary){
 const valid=parseSavingsGoals(JSON.stringify(next));
 if(readSavingsGoals()!==expected)throw new Error("Cíle se mezitím změnily. Zopakuj obnovení.");
 window.localStorage.setItem(SAVINGS_GOALS_KEY,JSON.stringify(valid));
 window.dispatchEvent(new Event(SAVINGS_GOALS_EVENT));
}


/** Aggregate explicitly entered cash commitments, not available assets.
 * Deposits continue through each deadline even if the target is already
 * covered, matching the individual goal forecast. Never infer reallocations. */
export function summarizeSavingsGoals(library:SavingsGoalLibrary,asOf:string,budgetCzk:number|null=null,horizonMonths=12){
 if(!Number.isInteger(horizonMonths)||horizonMonths<1||horizonMonths>60)return null;
 if(!validCalendarDate(asOf)||asOf<"1900-01-01"||asOf>"2200-12-31")return null;
 if(budgetCzk!==null&&(!Number.isFinite(budgetCzk)||budgetCzk<0||budgetCzk>1e9))return null;
 const records=parseSavingsGoals(JSON.stringify(library)).records;
 const cents=(n:number)=>Math.round(n*100);
 const budget=budgetCzk===null?null:cents(budgetCzk);
 const rows=records.map(goal=>({goal,forecast:calculateSavingsGoal({...goal,asOf})}));
 const first=Number(asOf.slice(0,4))*12+Number(asOf.slice(5,7));
 const months=Array.from({length:Math.min(horizonMonths,2201*12-first)},(_,i)=>{
   const index=first+i;
   const date=String(Math.floor(index/12))+"-"+String(index%12+1).padStart(2,"0")+"-01";
   const scheduled=records.filter(g=>g.deadline>=date);
   const planned=scheduled.reduce((sum,g)=>sum+cents(g.monthlyCzk),0);
   return {date,plannedCzk:planned/100,goalCount:scheduled.filter(g=>g.monthlyCzk>0).length,
     budgetRemainingCzk:budget===null?null:(budget-planned)/100};
 });
 return {
   targetCzk:records.reduce((sum,g)=>sum+cents(g.targetCzk),0)/100,
   reservedCzk:records.reduce((sum,g)=>sum+cents(g.reservedCzk),0)/100,
   remainingCzk:records.reduce((sum,g)=>sum+Math.max(0,cents(g.targetCzk)-cents(g.reservedCzk)),0)/100,
   overdueCount:rows.filter(r=>!r.forecast).length,
   overdueUnfundedCount:rows.filter(r=>!r.forecast&&r.goal.reservedCzk<r.goal.targetCzk).length,
   projectedCoveredCount:rows.filter(r=>r.forecast?.fundedByDeadline).length,
   futureShortfallCzk:rows.reduce((sum,r)=>sum+(r.forecast?cents(r.forecast.shortfallCzk):0),0)/100,
   months,
   totalPlannedCzk:months.reduce((sum,r)=>sum+cents(r.plannedCzk),0)/100,
   overBudgetMonths:months.filter(r=>r.budgetRemainingCzk!==null&&r.budgetRemainingCzk<0).length,
 };
}


/** Read-only, 12-month priority scenario. Each monthly allocation is capped
 * by the saved monthly amount, remaining target and available budget.
 * Priority first, then deadline, then stable ID. Unused money stays unassigned;
 * neither existing reserved balances nor the saved plan are modified. */
export function simulateSavingsGoalAllocation(library:SavingsGoalLibrary,asOf:string,budgetCzk:number){
 const summary=summarizeSavingsGoals(library,asOf,budgetCzk);
 if(!summary)return null;
 const rank={high:0,normal:1,low:2};
 const cents=(n:number)=>Math.round(n*100);
 const budget=cents(budgetCzk);
 const records=parseSavingsGoals(JSON.stringify(library)).records
   .sort((a,b)=>rank[a.priority??"normal"]-rank[b.priority??"normal"]||
      a.deadline.localeCompare(b.deadline)||(a.id<b.id?-1:a.id>b.id?1:0));
 const states=records.map(goal=>({goal,remaining:Math.max(0,cents(goal.targetCzk)-cents(goal.reservedCzk)),allocated:0,first:0}));
 const months=summary.months.map((month,i)=>{
   let available=budget;
   for(const state of states){
     if(state.goal.deadline<month.date||state.remaining===0)continue;
     const allocation=Math.min(available,state.remaining,cents(state.goal.monthlyCzk));
     state.remaining-=allocation;
     state.allocated+=allocation;
     if(i===0)state.first=allocation;
     available-=allocation;
   }
   return {date:month.date,allocatedCzk:(budget-available)/100,unusedCzk:available/100};
 });
 return {months,goals:states.map(s=>({id:s.goal.id,name:s.goal.name,priority:s.goal.priority??"normal",
   deadline:s.goal.deadline,firstMonthCzk:s.first/100,totalAllocatedCzk:s.allocated/100,remainingCzk:s.remaining/100})),
   totalAllocatedCzk:states.reduce((sum,s)=>sum+s.allocated,0)/100,
   unusedCzk:months.reduce((sum,m)=>sum+cents(m.unusedCzk),0)/100};
}
