import {validLocalQuestion} from "./local-analysis.ts";
import {inspectQuestionPeriod} from "./ai-question-parameters.ts";
import {inspectStructuredReadScope} from "./ai-structured-read-scope.ts";
import {planUnifiedAnalysis} from "./ai-unified-analysis.ts";
import type {SemanticScope} from "./ai-derived-semantics.ts";

export const MAX_BATCH_QUESTIONS=4;
type Meaning=NonNullable<ReturnType<typeof planUnifiedAnalysis>["semantic"]>;
type Item={index:number;question:string;mode:"canonical"|"derived";semantic:Meaning};
type Failure={index:number;status:string;reason:string|null};

// An explicit sentence boundary is not evidence that the next question
// is independent. Reject recognizable references and conjunction starts.
// This is a conservative lexical guard, not a coreference resolver.
function dependentClause(question:string){
 const q=question.normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase();
 return /^(?:a|ale|nebo|takze|tedy|take|potom|pak|stejne|to|toto|tam|ten|ta|ty|co z toho)\b/u.test(q)||
   /\b(?:z toho|z nich|z nej|z ni|z tehoz|z te same|stejne obdobi|stejnem obdobi|stejny ticker|stejne pozice|predchozi odpovedi|vyse uveden\w*|prvniho vysledku|druheho vysledku)\b/u.test(q);
}
type BoundaryMode="question-marks"|"additive-connectors";
// Explicit additive connectors only. Bare "a", commas and comparison
// operands are not boundaries. Preserve raw clause text and ticker bytes.
const additiveSeparator=/(?: *, *)? +a +(?:z[áa]rove[ňn]|tak[ée]|d[áa]le|nav[íi]c) +/iu;
/** Candidate boundary only: malformed batches must not fall through to
 * single-question metric selection. The full planner validates syntax. */
export function hasExplicitBatchBoundary(question:string){
 return question.slice(0,-1).includes("?")||additiveSeparator.test(question);
}
function splitBatch(question:string){
 const body=question.slice(0,-1);
 const hard=body.split("?");
 if(hard.length>1){
   // No mixed delimiter mode yet: do not overlook an additive clause.
   if(hard.some(part=>additiveSeparator.test(part)))return null;
   return {mode:"question-marks" as const,parts:hard.map(s=>s.trim())};
 }
 // Conditionals, alternatives and restrictive language can have a scope
 // spanning the connector; do not make those independent requests.
 const normalized=body.normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase();
 if(/\b(?:pokud|jestli(?:ze)?|kdyby|ledaze|nebo|anebo|vyhradne|pouze|jen|bez|krome|ani)\b/u.test(normalized))return null;
 const parts=body.split(additiveSeparator).map(s=>s.trim());
 return {mode:"additive-connectors" as const,parts};
}
/** Bounded, explicitly delimited batch. Only two to four complete,
 * independent clauses, separated by question marks or explicit additive
 * connectors. Do not split bare conjunctions, comma lists, contrasts,
 * quoted material or ticker punctuation.
 * No global route, confirmation, period or identity is inferred.
 * No data access or execution, including when every item is reviewable. */
export function planFinancialQuestionBatch(question:unknown,referenceDate:string){
 if(!validLocalQuestion(question))throw Error("Invalid batch question");
 inspectQuestionPeriod(question,referenceDate);
 const base={schema:"financeos-financial-question-batch-v1" as const,question,referenceDate,
   financialDataRead:false as const,financialDataFetched:false as const,semanticVerified:false as const,
   executionAuthorized:false as const,modelUsed:false as const,requiresUserConfirmation:true as const};
 const empty={boundaryMode:null,items:[] as Item[],requiredReports:[] as SemanticScope[],confirmationRequirements:[] as {index:number;required:Meaning["requiredConfirmations"]}[],requestCount:0};
 if(inspectStructuredReadScope(question).status==="unsupported-action")
   return {...base,...empty,status:"unsupported" as const,reason:"explicit-action" as const,failures:[] as Failure[]};
 if(!question.endsWith("?")||/["“”„‟«»‘’‚‛;()[\]{}]/u.test(question))
   return {...base,...empty,status:"clarify" as const,reason:"unsupported-boundaries" as const,failures:[] as Failure[]};
 const split=splitBatch(question);
 if(!split)return {...base,...empty,status:"clarify" as const,reason:"unsupported-boundaries" as const,failures:[] as Failure[]};
 const {parts}=split;
 if(parts.length<2||parts.length>MAX_BATCH_QUESTIONS||parts.some(s=>!s||!validLocalQuestion(s+"?")))
   return {...base,...empty,status:"clarify" as const,reason:"invalid-batch-size-or-clause" as const,failures:[] as Failure[]};
 const clauses=parts.map(s=>s+"?");
 const items:Item[]=[],failures:Failure[]=[];
 for(const [index,clause] of clauses.entries()){
   if(dependentClause(clause)){
     failures.push({index,status:"clarify",reason:"dependent-clause"});
     continue;
   }
   const plan=planUnifiedAnalysis(clause,referenceDate);
   if(plan.status!=="review"||!plan.mode||!plan.semantic){
     failures.push({index,status:plan.status,reason:plan.reason});
     continue;
   }
   items.push({index,question:clause,mode:plan.mode,semantic:plan.semantic});
 }
 // Atomic planning: one unresolved clause suppresses the complete plan.
 // Diagnostics contain only failing clause positions and reasons.
 if(failures.length)return {...base,...empty,status:failures.some(f=>f.status==="unsupported")?"unsupported" as const:"clarify" as const,
   reason:"unresolved-clause" as const,failures};
 return {...base,status:"review" as const,reason:null,failures:[] as Failure[],items,boundaryMode:split.mode as BoundaryMode,
   requiredReports:[...new Set(items.flatMap(i=>i.semantic.requiredReports))],
   confirmationRequirements:items.map(i=>({index:i.index,required:[...i.semantic.requiredConfirmations]})),
   requestCount:items.reduce((sum,i)=>sum+i.semantic.requests.length,0)};
}
