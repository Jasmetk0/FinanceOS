import {parseFinancialView} from "./ai-financial-view.ts";
import {simulationPresentation} from "./ai-simulation-presentation.ts";
import {CHAT_ANALYSIS_QUESTIONS,validLocalQuestion,type LocalFinding,type LocalAnalysisQuestion} from "./local-analysis.ts";
import {MAX_AI_CHAT_THREADS,MAX_AI_CHAT_TURNS,type AiChatThread,type AiChatTurn} from "./ai-chat-session.ts";
export const MAX_CHAT_HISTORY_BYTES=1024*1024;
export const AI_CHAT_HISTORY_SCHEMA="financeos-chat-history-v1" as const;
export type ChatHistory={schema:typeof AI_CHAT_HISTORY_SCHEMA;threads:AiChatThread[]};
export type ChatHistoryState={revision:string|null;history:ChatHistory};
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const keys=(r:Record<string,unknown>,expected:string[])=>Object.keys(r).length===expected.length&&expected.every(k=>Object.hasOwn(r,k));
const plain=(v:unknown,max:number):v is string=>typeof v==="string"&&v.length<=max&&v.trim()===v&&v.length>0&&!/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/.test(v);
export const validChatTitle=(v:unknown):v is string=>plain(v,80)&&!/\n|\t/.test(v);
const id=(v:unknown,prefix:string):v is string=>typeof v==="string"&&new RegExp("^"+prefix+"-[1-9][0-9]{0,8}$").test(v);
const date=(v:unknown):v is string=>typeof v==="string"&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
const model=(v:unknown):v is string=>typeof v==="string"&&/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}(:[a-zA-Z0-9][a-zA-Z0-9._-]{0,79})?$/.test(v);
export function parseChatHistory(raw:unknown):ChatHistory|null{
 if(!record(raw)||!keys(raw,["schema","threads"])||raw.schema!==AI_CHAT_HISTORY_SCHEMA||!Array.isArray(raw.threads)||raw.threads.length>MAX_AI_CHAT_THREADS)return null;
 const threads:AiChatThread[]=[],seen=new Set<string>();
 for(const t of raw.threads){
   if(!record(t)||!keys(t,Object.hasOwn(t,"title")?["id","title","turns"]:["id","turns"])||!id(t.id,"chat")||seen.has(t.id)||(Object.hasOwn(t,"title")&&!validChatTitle(t.title))||!Array.isArray(t.turns)||t.turns.length>MAX_AI_CHAT_TURNS)return null;
   seen.add(t.id);const turns:AiChatTurn[]=[];
   for(const v of t.turns){
     if(!record(v)||!keys(v,["id","question","topic","model","receivedAt","summary","evidence",...(Object.hasOwn(v,"simulation")?["simulation"]:[]),...(Object.hasOwn(v,"financialView")?["financialView"]:[])])||!id(v.id,"turn")||seen.has(v.id)||!validLocalQuestion(v.question)||!model(v.model)||!date(v.receivedAt)||!plain(v.summary,1200))return null;
     const scope=CHAT_ANALYSIS_QUESTIONS.find(q=>q.id===v.topic);
     if(!scope||!Array.isArray(v.evidence)||v.evidence.length!==scope.findings.length)return null;
     const evidence:LocalFinding[]=[],ids=new Set<string>();
     for(const e of v.evidence){
       if(!record(e)||!keys(e,["id","title","status","detail"])||typeof e.id!=="string"||!scope.findings.some(k=>k===e.id)||ids.has(e.id)||!plain(e.title,100)||!plain(e.detail,2048)||!["observed","attention","unavailable"].some(s=>s===e.status))return null;
       ids.add(e.id);evidence.push({id:e.id,title:e.title,status:e.status as LocalFinding["status"],detail:e.detail});
     }
     const simulation=Object.hasOwn(v,"simulation")&&scope.id==="simulation"?simulationPresentation(v.simulation,evidence):null;
     if(Object.hasOwn(v,"simulation")&&!simulation)return null;
     const financialView=Object.hasOwn(v,"financialView")?parseFinancialView(v.financialView,scope.id,evidence):null;
     if(Object.hasOwn(v,"financialView")&&!financialView)return null;
     seen.add(v.id);turns.push({id:v.id,question:v.question,topic:scope.id as LocalAnalysisQuestion,model:v.model,receivedAt:v.receivedAt,summary:v.summary,evidence,...(simulation?{simulation:simulation.inputs}:{}),...(financialView?{financialView}:{})});
   }
   threads.push({id:t.id,...(typeof t.title==="string"?{title:t.title}:{}),turns});
 }
 const history={schema:AI_CHAT_HISTORY_SCHEMA,threads};
 return new TextEncoder().encode(JSON.stringify(history)).length<=MAX_CHAT_HISTORY_BYTES?history:null;
}
export function validHistoryRevision(v:unknown):v is string|null{return v===null||(typeof v==="string"&&/^[a-f0-9]{64}$/.test(v));}
export function parseChatHistoryState(raw:unknown):ChatHistoryState|null{
 if(!record(raw)||!keys(raw,["revision","history"])||!validHistoryRevision(raw.revision))return null;
 const history=parseChatHistory(raw.history);
 return history?{revision:raw.revision,history}:null;
}
export function nextChatSequence(threads:AiChatThread[]){
 return Math.max(1,...threads.flatMap(t=>[Number(t.id.slice(5)),...t.turns.map(v=>Number(v.id.slice(5)))]));
}
