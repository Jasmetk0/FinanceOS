import {GOAL_OPTIMIZATION_SCHEMA,parseGoalScenario,type GoalScenario} from "../shared/ai-goal-optimization.ts";
import {GOAL_ANALYSIS_SCHEMA} from "../shared/ai-goal-evidence.ts";
import {HISTORY_ANALYSIS_SCHEMA} from "../shared/ai-history-evidence.ts";
import {TRADE_ANALYSIS_SCHEMA} from "../shared/ai-trade-evidence.ts";
import {POSITION_ANALYSIS_SCHEMA,parsePositionSymbol} from "../shared/ai-position-evidence.ts";
import {SIMULATION_ANALYSIS_SCHEMA,buildSimulationAnalysis} from "../shared/ai-simulation-evidence.ts";
import {createHash,randomBytes} from "node:crypto";
import {INCOME_ANALYSIS_SCHEMA,PORTFOLIO_ANALYSIS_SCHEMA,BUDGET_ANALYSIS_SCHEMA,buildLocalQuestionHandoff,type LocalAnalysis} from "../shared/local-analysis.ts";
export function approvedModelHandoff(raw:unknown,model:string,report:LocalAnalysis){
 if(!raw||typeof raw!=="object"||Array.isArray(raw))return null;
 const r=raw as Record<string,unknown>;
 if(Object.keys(r).length!==3||r.model!==model||r.confirmed!==true||typeof r.handoff!=="string"||r.handoff.length>12000)return null;
 try{
   const candidate=JSON.parse(r.handoff);
   if(typeof candidate?.question?.id!=="string"||typeof candidate?.receivedAt!=="string")return null;
   const canonical=buildLocalQuestionHandoff(report,candidate.question.id,candidate.receivedAt,candidate.customQuestion,candidate.conversation?.excerpts,candidate.simulation,candidate.preferences?.profile,candidate.positionSymbol,candidate.goalScenario);
   if(!canonical||JSON.stringify(canonical,null,2)!==r.handoff)return null;
   return canonical;
 }catch{return null;}
}
export async function readModelApproval(request:Request):Promise<unknown>{
 if(request.headers.get("content-type")?.split(";")[0].trim().toLowerCase()!=="application/json")throw Error("Invalid body type");
 const reader=request.body?.getReader();
 if(!reader)throw Error("Missing body");
 const decoder=new TextDecoder("utf-8",{fatal:true});let bytes=0,text="";
 try{
   for(;;){
     const {done,value}=await reader.read();if(done)break;
     bytes+=value.byteLength;if(bytes>32768)throw Error("Body too large");
     text+=decoder.decode(value,{stream:true});
   }
   return JSON.parse(text+decoder.decode());
 }finally{void reader.cancel().catch(()=>{});reader.releaseLock();}
}


/** Process-local, short-lived, single-use authorization. Only hashes of
 * the approved scope are retained, never the financial report itself.
 * This prevents accidental replay, not arbitrary trusted local clients
 * from submitting a new approval. Restart invalidates all grants. */
export function createModelApprovalRegistry(now:()=>number=Date.now){
 const grants=new Map<string,{digest:string;expiresAt:number}>();
 const digest=(model:string,handoff:string)=>createHash("sha256").update(JSON.stringify([model,handoff])).digest("hex");
 const ttlMs=60000,maxGrants=64;
 function prune(time:number){
   for(const [key,grant] of grants)if(grant.expiresAt<=time)grants.delete(key);
 }
 return {
   issue(model:string,handoff:string){
     const time=now();prune(time);
     if(grants.size>=maxGrants)return null;
     const token=randomBytes(32).toString("hex");
     grants.set(token,{digest:digest(model,handoff),expiresAt:time+ttlMs});
     return {token,expiresAt:time+ttlMs};
   },
   consume(token:unknown,model:string,handoff:string){
     if(typeof token!=="string"||! /^[a-f0-9]{64}$/.test(token))return false;
     const time=now();prune(time);
     const grant=grants.get(token);
     if(!grant)return false;
     // Consume even on mismatch: no retries with a presented grant.
     grants.delete(token);
     return grant.digest===digest(model,handoff);
   },
 };
}

/** Dispatch only to the explicit allowlisted budget scope. Canonical matching
 * still checks the exact report marker, topic, current evidence and consent. */
export function requestsBudgetAnalysis(raw:unknown){
 if(!raw||typeof raw!=="object"||Array.isArray(raw))return false;
 const handoff=(raw as Record<string,unknown>).handoff;
 if(typeof handoff!=="string"||handoff.length>12000)return false;
 try{return JSON.parse(handoff)?.reportSchema===BUDGET_ANALYSIS_SCHEMA;}catch{return false;}
}

export function requestsPortfolioAnalysis(raw:unknown){
 if(!raw||typeof raw!=="object"||Array.isArray(raw))return false;
 const handoff=(raw as Record<string,unknown>).handoff;
 if(typeof handoff!=="string"||handoff.length>12000)return false;
 try{return JSON.parse(handoff)?.reportSchema===PORTFOLIO_ANALYSIS_SCHEMA;}catch{return false;}
}

export function requestsIncomeAnalysis(raw:unknown){
 if(!raw||typeof raw!=="object"||Array.isArray(raw))return false;
 const handoff=(raw as Record<string,unknown>).handoff;
 if(typeof handoff!=="string"||handoff.length>12000)return false;
 try{return JSON.parse(handoff)?.reportSchema===INCOME_ANALYSIS_SCHEMA;}catch{return false;}
}

/** Explicit simulation scope is pure computation, never a ledger read. Invalid
 * requests fail closed instead of falling through to real financial data. */
export function requestedSimulationAnalysis(raw:unknown):{requested:false}|{requested:true;report:LocalAnalysis|null}{
 if(!raw||typeof raw!=="object"||Array.isArray(raw))return {requested:false};
 const handoff=(raw as Record<string,unknown>).handoff;
 if(typeof handoff!=="string"||handoff.length>12000)return {requested:false};
 try{
   const candidate=JSON.parse(handoff);
   if(candidate?.reportSchema!==SIMULATION_ANALYSIS_SCHEMA)return {requested:false};
   return {requested:true,report:buildSimulationAnalysis(candidate.simulation)};
 }catch{return {requested:false};}
}

/** Explicit selected-position scope; invalid selector never falls through to broader evidence. */
export function requestedPositionAnalysis(raw:unknown):{requested:false}|{requested:true;symbol:string|null}{
 if(!raw||typeof raw!=="object"||Array.isArray(raw))return {requested:false};
 const handoff=(raw as Record<string,unknown>).handoff;
 if(typeof handoff!=="string"||handoff.length>12000)return {requested:false};
 try{const c=JSON.parse(handoff);return c?.reportSchema===POSITION_ANALYSIS_SCHEMA?{requested:true,symbol:parsePositionSymbol(c.positionSymbol)}:{requested:false};}catch{return {requested:false};}
}

export function requestedTradeAnalysis(raw:unknown):{requested:false}|{requested:true;symbol:string|null}{
 if(!raw||typeof raw!=="object"||Array.isArray(raw))return {requested:false};
 const handoff=(raw as Record<string,unknown>).handoff;
 if(typeof handoff!=="string"||handoff.length>12000)return {requested:false};
 try{const c=JSON.parse(handoff);return c?.reportSchema===TRADE_ANALYSIS_SCHEMA?{requested:true,symbol:parsePositionSymbol(c.positionSymbol)}:{requested:false};}catch{return {requested:false};}
}

export function requestsHistoryAnalysis(raw:unknown){
 if(!raw||typeof raw!=="object"||Array.isArray(raw))return false;
 const handoff=(raw as Record<string,unknown>).handoff;
 if(typeof handoff!=="string"||handoff.length>12000)return false;
 try{return JSON.parse(handoff)?.reportSchema===HISTORY_ANALYSIS_SCHEMA;}catch{return false;}
}

export function requestsGoalAnalysis(raw:unknown){
 if(!raw||typeof raw!=="object"||Array.isArray(raw))return false;
 const handoff=(raw as Record<string,unknown>).handoff;
 if(typeof handoff!=="string"||handoff.length>12000)return false;
 try{return JSON.parse(handoff)?.reportSchema===GOAL_ANALYSIS_SCHEMA;}catch{return false;}
}

export function requestedGoalOptimization(raw:unknown):{requested:false}|{requested:true;scenario:GoalScenario|null}{
 if(!raw||typeof raw!=="object"||Array.isArray(raw))return {requested:false};
 const handoff=(raw as Record<string,unknown>).handoff;
 if(typeof handoff!=="string"||handoff.length>12000)return {requested:false};
 try{const c=JSON.parse(handoff);return c?.reportSchema===GOAL_OPTIMIZATION_SCHEMA?{requested:true,scenario:parseGoalScenario(c.goalScenario)}:{requested:false};}catch{return {requested:false};}
}
