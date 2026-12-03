import type {FinancialView} from "./ai-financial-view.ts";
import type {SimulatorInputs} from "../simulator/engine.ts";
import {MAX_LOCAL_CONVERSATION_EXCERPTS,parseLocalConversationExcerpts,type LocalAnalysisQuestion,type LocalFinding} from "./local-analysis.ts";
export const MAX_AI_CHAT_THREADS=6;
export const MAX_AI_CHAT_TURNS=12;
export type AiChatTurn={
 id:string;question:string;topic:LocalAnalysisQuestion;model:string;receivedAt:string;
 summary:string;evidence:LocalFinding[];simulation?:SimulatorInputs;financialView?:FinancialView;
};
export type AiChatThread={id:string;title?:string;turns:AiChatTurn[]};
/** Session-only in-memory data. No implicit cross-chat or cross-topic context. */
export function chatExcerpts(thread:AiChatThread,topic:LocalAnalysisQuestion){
 if(topic==="position"||topic==="trades")return []; // No cross-symbol history attachment.
 const relevant=thread.turns.filter(t=>t.topic===topic).slice(-MAX_LOCAL_CONVERSATION_EXCERPTS);
 return relevant.length?parseLocalConversationExcerpts(relevant.map(t=>({question:t.question,summary:t.summary}))):[];
}
export function addChatTurn(threads:readonly AiChatThread[],threadId:string,turn:AiChatTurn):AiChatThread[]{
 return threads.map(thread=>thread.id!==threadId||thread.turns.length>=MAX_AI_CHAT_TURNS||thread.turns.some(t=>t.id===turn.id)?thread:{...thread,turns:[...thread.turns,turn]});
}
