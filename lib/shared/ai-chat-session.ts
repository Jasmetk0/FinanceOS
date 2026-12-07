import type {FinancialView} from "./ai-financial-view.ts";
import type {SimulatorInputs} from "../simulator/engine.ts";
import {parsePositionSymbol} from "./ai-position-evidence.ts";
import {CHAT_ANALYSIS_QUESTIONS,MAX_LOCAL_CONVERSATION_EXCERPTS,parseLocalConversationExcerpts,type LocalAnalysisQuestion,type LocalFinding} from "./local-analysis.ts";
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

/** A local UI suggestion, never a permission or an instruction to the model.
 * Only the last completed turn in this thread is considered. Old snapshots
 * contain the ticker in canonical finding prefixes, not in model prose. */
export function lastChatContext(thread:AiChatThread):{topic:LocalAnalysisQuestion;positionSymbol?:string}|null{
 const last=thread.turns.at(-1);
 if(!last)return null;
 const scope=CHAT_ANALYSIS_QUESTIONS.find(q=>q.id===last.topic);
 if(!scope)return null;
 if(last.topic!=="position"&&last.topic!=="trades")return {topic:last.topic};
 if(last.evidence.length!==scope.findings.length||!scope.findings.every(id=>last.evidence.filter(e=>e.id===id).length===1))return null;
 const symbols=last.evidence.map(e=>parsePositionSymbol(/^Ticker ([A-Z0-9][A-Z0-9._-]{0,31})\. /.exec(e.detail)?.[1]));
 const symbol=symbols[0];
 return symbol&&symbols.every(s=>s===symbol)?{topic:last.topic,positionSymbol:symbol}:null;
}
