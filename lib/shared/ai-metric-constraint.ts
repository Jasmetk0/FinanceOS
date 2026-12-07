import {matchStructuredNamedMetricHints} from "./ai-structured-metric-hints.ts";
import {validLocalQuestion} from "./local-analysis.ts";

export type MetricConstraint={kind:"ordinary"|"contrast"|"clarify";positive:string|null;excluded:string[];included:string[];semanticVerified:false};
const normalize=(q:string)=>q.normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().trim();
// Narrow additional inflections and explicit unit phrases for contrast clauses.
// A generic "výnos" or "příjem" alone is intentionally not enough.
const aliases:Readonly<Record<string,RegExp>>={
 "budget-expenses":/\bvydaj(?:e|u|um|ich)\b/u,
 "budget-income":/\bbezneho prijmu\b/u,
 "budget-savings":/\bmir[auy] uspor\b/u,
 "portfolio-rate":/\b(?:vynosnost v procentech|procentni vynosnost|jednoduch(?:a|ou|y) vynosnost)\b/u,
 "position-value":/\b(?:cen[auy] pozice|celkove oceneni drzby)\b/u,
 "position-quantity":/\bpoc(?:et|tu) kusu\b/u,
 "goal-income":/\b(?:mesicni prijem|mesicniho prijmu)\b/u,
 "goal-rate":/\bmir[auy] vyberu\b/u,
 "goal-capital":/\bpotrebneho kapitalu\b/u
};
function hints(text:string,ids:readonly string[]){
 const base=new Set(matchStructuredNamedMetricHints(text,ids));
 return ids.filter(id=>base.has(id)||aliases[id]?.test(text));
}
const boundary=/\b(?:ne|nikoli|nikoliv|nechci|nezajima|neuvad[eě]j|vynech|bez|nech stranou)\b/u;
const negative=/\b(?:ne|nikoli|nikoliv|nechci|nezajima|neuvadej|vynech|nech stranou)\b/u;
const clarify=():MetricConstraint=>({kind:"clarify",positive:null,excluded:[],included:[],semanticVerified:false});
/** Recognize only explicit, single contrast constructions. Not a general
 * Czech parser, permission check, or semantic verifier. Unknown contrasts
 * abstain; ordinary requests preserve the original selector. */
export function inspectMetricConstraint(question:unknown,allowedIds:readonly string[]):MetricConstraint{
 if(!validLocalQuestion(question)||!allowedIds.length||allowedIds.length>8||new Set(allowedIds).size!==allowedIds.length)throw Error("Invalid constraint input");
 const q=normalize(question);
 // A complete, explicit exclusion of the three separately recorded
 // supplementary income categories names ordinary income, not subtraction
 // from an arbitrary total. Partial/unknown exclusions stay unresolved.
 const incomeExclusion=/^(?:kolik korun cinily|jake byly|uved) prijmy bez (.+?)[?.]?$/u.exec(q);
 if(incomeExclusion){
   const parts=incomeExclusion[1].split(/\s*,\s*|\s+a\s+/u);
   const names:Readonly<Record<string,string>>={daru:"budget-gifts",uroku:"budget-interest",cashbacku:"budget-cashback"};
   const excluded=parts.map(p=>Object.hasOwn(names,p)?names[p]:null);
   if(excluded.length!==3||new Set(excluded).size!==3||excluded.some(id=>id===null||!allowedIds.includes(id))||!allowedIds.includes("budget-income"))return clarify();
   return {kind:"contrast",positive:"bezne prijmy",excluded:excluded as string[],included:["budget-income"],semanticVerified:false};
 }
 if(/\bbez\s+(?:daru|uroku|cashbacku)\b/u.test(q))return clarify();

 // "nejen ... ale i ..." is additive rather than an exclusion.
 if(/\bnejen\b/u.test(q)&&!negative.test(q))return {kind:"ordinary",positive:question,excluded:[],included:[],semanticVerified:false};
 const positiveMarker="(?:ale|nybrz|jen|pouze|zajima me|potrebuji|ukaz(?: jen)?|zobraz|chci)";
 let excludedText="",positive="",extended=false;
 let m=new RegExp("^\\s*(?:nechci|nezajima me|nech stranou|ne)\\s+(.+?),\\s*"+positiveMarker+"\\s+(.+)$","u").exec(q);
 if(m){excludedText=m[1];positive=m[2];}
 else{
   m=new RegExp("^(.+?)\\s+(?:vynech|neuvadej)(?:,\\s*|\\s+a\\s+)"+positiveMarker+"\\s+(.+)$","u").exec(q);
   if(m){excludedText=m[1];positive=m[2];}
   else{
     m=/^(.+?),\s*(?:nikoli|nikoliv|ne)\s+(.+)$/u.exec(q);
     if(m){positive=m[1];excludedText=m[2];}
   }
 }
 if(!positive||!excludedText){
   // Explicit postfix exclusion with an independently marked positive clause.
   const postfix=/^(.+?)\s+nechci,\s*(?:ukaz|zobraz|jen|pouze)\s+(.+)$/u.exec(q);
   const positiveFirst=/^(?:jen|pouze)\s+([^;]+);\s*(.+?)\s+(?:me nezajima|neuvadej|vynech)[.!?]?$/u.exec(q);
   const yesNo=/^(.+?)\s+ano,\s*(.+?)\s+(?:vubec )?ne[.!?]?$/u.exec(q);
   if(postfix){excludedText=postfix[1];positive=postfix[2];extended=true;}
   else if(positiveFirst){positive=positiveFirst[1];excludedText=positiveFirst[2];extended=true;}
   else if(yesNo){positive=yesNo[1];excludedText=yesNo[2];extended=true;}
 }
 if(!positive||!excludedText){
   return negative.test(q)?clarify():{kind:"ordinary",positive:question,excluded:[],included:[],semanticVerified:false};
 }
 // Do not guess through nesting, exceptions, further clauses, or a
 // second contrast. "bez" inside a phrase is intentionally conservative.
 if(boundary.test(positive)||negative.test(excludedText)||/[;!?].+|,/.test(positive)||/[;!?].+|,/.test(excludedText))return clarify();
 if(extended){
   if(/\b(?:nebo|anebo|ci|pokud|jestlize|krome|vyjma|mozna)\b/u.test(positive+" "+excludedText))return clarify();
   // A conjunction with an unknown component is not an explicit list.
   const parts=[positive,excludedText].flatMap(s=>s.split(/\s+(?:a|ani)\s+/u));
   if(parts.length>8||parts.some(s=>hints(s,allowedIds).length!==1))return clarify();
 }
 const excluded=hints(excludedText,allowedIds),included=hints(positive,allowedIds);
 if(!excluded.length||!included.length||included.some(id=>excluded.includes(id)))return clarify();
 // Only use explicit positive metric mentions. Never add anything based
 // on excluded words, or assume missing metrics are wanted.
 return {kind:"contrast",positive,excluded,included,semanticVerified:false};
}
export function applyMetricConstraint(constraint:MetricConstraint,proposed:readonly string[],allowedIds:readonly string[]){
 if(new Set(proposed).size!==proposed.length||!proposed.every(id=>allowedIds.includes(id)))throw Error("Invalid proposed metric IDs");
 if(!["ordinary","contrast","clarify"].includes(constraint.kind)||[constraint.included,constraint.excluded].some(ids=>new Set(ids).size!==ids.length||!ids.every(id=>allowedIds.includes(id)))||constraint.included.some(id=>constraint.excluded.includes(id)))throw Error("Invalid metric constraint");
 if(constraint.kind==="ordinary")return [...proposed];
 if(constraint.kind==="clarify")return [];
 // A recognized contrast is still a hint, not an automatic answer.
 return allowedIds.filter(id=>constraint.included.includes(id)&&!constraint.excluded.includes(id));
}
