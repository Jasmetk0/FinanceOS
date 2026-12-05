import {validLocalQuestion} from "./local-analysis.ts";
import {parsePositionSymbol} from "./ai-position-evidence.ts";

/** Lexical ticker hints only, never automatic symbol selection. Explicit
 * uppercase identifiers and labeled tickers are treated conservatively.
 * Lowercase company names and arbitrary natural-language references are
 * not resolved by this parser. */
export function inspectPositionQuestionIdentity(question:unknown,confirmedTicker:unknown){
 if(!validLocalQuestion(question))throw Error("Invalid position question");
 const confirmed=parsePositionSymbol(confirmedTicker);
 const ignored=new Set(["CZK","EUR","USD","GBP","CHF","JPY","KČ","KC","KS","XIRR","ATH","ETF"]);
 const candidates=new Set<string>();
 for(const m of question.matchAll(/(?<![\p{L}\p{N}._-])[A-Z][A-Z0-9]*(?:[._-][A-Z0-9]+)*(?![\p{L}\p{N}_-]|\.[\p{L}\p{N}])/gu)){
   const value=m[0];
   if((value.length>=2||value===confirmed)&&!ignored.has(value)&&parsePositionSymbol(value))candidates.add(value);
 }
 // Also recognize explicitly labeled identifiers regardless of case.
 for(const m of question.matchAll(/\b(?:ticker|symbol)\s*[:=]\s*([A-Za-z0-9]+(?:[._-][A-Za-z0-9]+)*)(?![\p{L}\p{N}_-]|\.[\p{L}\p{N}])/giu)){
   const value=m[1].toUpperCase();
   if(parsePositionSymbol(value))candidates.add(value);
 }
 // Explicit single-letter stock symbols after a position label.
 for(const m of question.matchAll(/\bpozice\s+([A-Z])(?=$|[\s?!,;])/gu))candidates.add(m[1]);
 const mentioned=[...candidates];
 const status=mentioned.length>1?"multiple" as const:
   !confirmed?"unconfirmed" as const:
   mentioned.length===1&&mentioned[0]!==confirmed?"mismatch" as const:"consistent" as const;
 return {status,mentioned,semanticVerified:false as const,executionAuthorized:false as const};
}
