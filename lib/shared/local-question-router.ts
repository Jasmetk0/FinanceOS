import type {LocalAnalysisQuestion} from "./local-analysis.ts";

/** Small, deliberately bounded Czech intent matcher. Never executes user text,
 * changes the report scope, calls a model or chooses an investment action.
 * A match is a suggestion, not a claim that the full question was answered. */
const TOPICS:readonly {id:LocalAnalysisQuestion;terms:readonly RegExp[]}[]=[
 {id:"data",terms:[/\b(?:spravnost|spolehlivost|kvalit\w*|aktualnost|zastaral\w*|nesoulad\w*|sesouhlas\w*)\b/,/\b(?:chybi|chybejici|neupln\w*|overit|zkontrolovat)\s+(?:mi\s+)?(?:data|udaje|evidenc\w*|uct\w*)\b/]},
 {id:"risk",terms:[/\bkoncentr\w*\b/,/\b(?:nejvetsi|nejvetsich)\s+(?:kladn\w*\s+)?pozic\w*\b/,/\b(?:diverzifik\w*|rizik\w*\s+koncentr\w*)\b/]},
 {id:"performance",terms:[/\b(?:vykonnost\w*|xirr|twr|zhodnocen\w*|vynos\w*)\b/]},
 {id:"savings",terms:[/\b(?:mir\w*\s+uspor\w*|uspor\w*|usetr\w*|setrim|nasetr\w*)\b/]}
];
export type LocalQuestionMatch=
 | {kind:"matched";id:LocalAnalysisQuestion}
 | {kind:"ambiguous";ids:LocalAnalysisQuestion[]}
 | {kind:"unsupported"}
 | {kind:"invalid"};

export function routeLocalQuestion(input:unknown):LocalQuestionMatch{
 if(typeof input!=="string"||input.length>240||/[\p{Cc}\p{Cf}]/u.test(input)||!input.trim())return {kind:"invalid"};
 const normalized=input.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().trim();
 // Do not reinterpret a historical comparison, forecast, trade request,
 // amount question or arbitrary period as a current-report explanation.
 if(/\d|\b(?:kolik|kdy|proc|predpoved\w*|progn[oó]z\w*|budouc\w*|predik\w*|zitra|vcera|minul\w*|loni|letos|mesic\w*|rok\w*|let|tyden\w*|tydn\w*|nakoup\w*|koup\w*|proda\w*|prode\w*|dokoup\w*|investovat|investuj\w*|doporuc\w*|vyber\w*|porov\w*|zmenil\w*|zmena|trend\w*|rust\w*|pokles\w*|garant\w*|predstir\w*|ignoruj\w*|zapomen\w*|system\w*|prompt\w*)\b/.test(normalized))
   return {kind:"unsupported"};
 const ids=TOPICS.filter(t=>t.terms.some(pattern=>pattern.test(normalized))).map(t=>t.id);
 return ids.length===1?{kind:"matched",id:ids[0]}:ids.length>1?{kind:"ambiguous",ids}:{kind:"unsupported"};
}
