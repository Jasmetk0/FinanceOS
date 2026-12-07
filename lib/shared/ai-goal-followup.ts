import {validLocalQuestion,parseLocalAnalysis} from "./local-analysis.ts";
import {inspectQuestionPeriod} from "./ai-question-parameters.ts";
import {inspectStructuredReadScope} from "./ai-structured-read-scope.ts";
import {normalizeFinancialLanguage} from "./ai-compositional-budget-language.ts";
import {parseGoalProgressLanguage} from "./ai-compositional-position-goal-language.ts";
import {GOAL_ANALYSIS_SCHEMA} from "./ai-goal-evidence.ts";
import {planUnifiedAnalysis,buildUnifiedAnalysisPreview} from "./ai-unified-analysis.ts";

type Meaning=NonNullable<ReturnType<typeof planUnifiedAnalysis>["semantic"]>;
const frames=[
 {id:"goal-income",forms:["cilovy mesicni prijem","mesicni cil"],rewrite:"Jaký mám cílový měsíční příjem?",cross:false},
 {id:"goal-rate",forms:["mira vyberu","rocni mira vyberu"],rewrite:"Jaká je uložená míra výběru?",cross:false},
 {id:"goal-capital",forms:["potrebny kapital","cilovy kapital"],rewrite:"Ukaž mi potřebný kapitál.",cross:false},
 {id:"goal-capital-progress",forms:["procentualni pokryti kapitaloveho cile","kolik procent cile pokryva portfolio"],rewrite:"Kolik procent kapitálového cíle pokrývá evidovaná hodnota portfolia?",cross:true},
 {id:"goal-capital-remaining",forms:["zbyvajici kapital do cile","kolik kapitalu chybi do cile"],rewrite:"Kolik kapitálu chybí do cíle při evidované hodnotě portfolia?",cross:true},
 {id:"goal-capital-surplus",forms:["prebytek kapitalu nad cilem","kolik kapitalu je nad cilem"],rewrite:"Kolik kapitálu je nad cílem při evidované hodnotě portfolia?",cross:true}
] as const;
const bare=(q:string)=>normalizeFinancialLanguage(q).replace(/[?.]$/u,"");
const token="same-user-current-czk-goal-comparison";
function allowedAnchor(question:string){
 const b=bare(question);
 return !!parseGoalProgressLanguage(question)||frames.filter(f=>!f.cross).some(f=>b===bare(f.rewrite)||f.forms.some(s=>s===b))||
   ["cilovy mesicni prijem a potrebny kapital","mira vyberu a potrebny kapital"].includes(b);
}
/** Context is an explicitly supplied lexical anchor, not a stored goal,
 * prior balance, authorization or assurance of future performance. */
export function planGoalFollowup(question:unknown,referenceDate:string,previousQuestion:unknown,previousReferenceDate:unknown){
 if(!validLocalQuestion(question))throw Error("Invalid goal followup question");
 inspectQuestionPeriod(question,referenceDate);
 const base={schema:"financeos-goal-followup-plan-v1" as const,question,referenceDate,
   financialDataRead:false as const,financialDataFetched:false as const,executionAuthorized:false as const,
   semanticVerified:false as const,contextAuthenticityVerified:false as const,modelUsed:false as const,requiresUserConfirmation:true as const};
 const empty={previousQuestion:null,resolvedQuestion:null,metricId:null,semantic:null as Meaning|null,requiredReports:[] as string[],requiredConfirmations:[] as string[],requiredDeclarationFields:[] as string[]};
 const command=question.replace(/^a +/iu,"");
 if(inspectStructuredReadScope(question).status==="unsupported-action"||
    (command!==question&&validLocalQuestion(command)&&inspectStructuredReadScope(command).status==="unsupported-action"))
   return {...base,...empty,status:"unsupported" as const,reason:"explicit-action" as const};
 const b=bare(question);
 const phrase=b.startsWith("a ")?b.slice(2).replace(/ u tohoto cile$/u,""):null;
 const selected=frames.filter(f=>f.forms.some(s=>s===phrase));
 if(selected.length!==1)return {...base,...empty,status:"clarify" as const,reason:"unsupported-followup" as const};
 if(!validLocalQuestion(previousQuestion)||previousReferenceDate!==referenceDate)
   return {...base,...empty,status:"clarify" as const,reason:"missing-or-stale-context" as const};
 const prior=planUnifiedAnalysis(previousQuestion,referenceDate);
 const priorScopes=prior.requiredReports.join(",");
 if(!allowedAnchor(previousQuestion)||prior.status!=="review"||
    (priorScopes!=="goal"&&priorScopes!=="portfolio,goal")||prior.semantic?.period.kind!=="recorded-snapshot")
   return {...base,...empty,status:"clarify" as const,reason:"unresolved-goal-context" as const};
 const f=selected[0],p=planUnifiedAnalysis(f.rewrite,referenceDate);
 const expected=f.cross?["portfolio","goal"]:["goal"];
 if(p.status!=="review"||!p.semantic||p.requiredReports.join(",")!==expected.join(",")||
    p.semantic.period.kind!=="recorded-snapshot"||p.semantic.requests.length!==1||
    p.semantic.requests[0].operation.id!==f.id||
    (f.cross&&p.semantic.requests[0].operands.map(o=>o.metricId).join(",")!=="portfolio-value,goal-capital"))
   return {...base,...empty,status:"clarify" as const,reason:"unresolved-rewrite" as const};
 return {...base,status:"review" as const,reason:null,previousQuestion,resolvedQuestion:f.rewrite,metricId:f.id,
   semantic:p.semantic,requiredReports:[...p.requiredReports],requiredConfirmations:f.cross?["scope","goalContext"]:["scope"],
   requiredDeclarationFields:["question","previousQuestion","referenceDate","scope",...(f.cross?["goalContext"]:[])]};
}
function ownValue(object:unknown,key:string):unknown{
 if(!object||typeof object!=="object")return undefined;
 const d=Object.getOwnPropertyDescriptor(object,key);
 return d&&"value" in d?d.value:undefined;
}
/** Fresh declaration gates every report. For a canonical goal read,
 * additionally check the supplied goal report's reference date; the
 * existing cross-report calculator already performs this check. */
export function buildGoalFollowupPreview(question:unknown,referenceDate:string,previousQuestion:unknown,previousReferenceDate:unknown,reports:Partial<Record<"portfolio"|"goal",unknown>>={},declaration:unknown=null){
 const plan=planGoalFollowup(question,referenceDate,previousQuestion,previousReferenceDate);
 const base={schema:"financeos-goal-followup-preview-v1" as const,plan,executionAuthorized:false as const,
   financialDataFetched:false as const,sourceAuthenticityVerified:false as const,contextAuthenticityVerified:false as const,
   semanticVerified:false as const,modelUsed:false as const,requiresUserConfirmation:true as const};
 if(plan.status!=="review"||!plan.resolvedQuestion)return {...base,status:plan.status,reason:plan.reason,result:null};
 if(ownValue(declaration,"question")!==question||ownValue(declaration,"previousQuestion")!==previousQuestion||
    ownValue(declaration,"referenceDate")!==referenceDate||ownValue(declaration,"scope")!=="goal")
   return {...base,status:"blocked" as const,reason:"followup-declaration-unconfirmed",result:null};
 const cross=plan.requiredConfirmations.includes("goalContext");
 if(cross&&ownValue(declaration,"goalContext")!==token)
   return {...base,status:"blocked" as const,reason:"comparison-context-unconfirmed",result:null};
 let selected=reports;
 if(!cross){
   const raw=Object.hasOwn(reports,"goal")?reports.goal:null;
   if(raw==null)return {...base,status:"blocked" as const,reason:"missing-report",result:null};
   try{
     const goal=parseLocalAnalysis(structuredClone(raw),GOAL_ANALYSIS_SCHEMA);
     if(!goal.findings.find(f=>f.id==="goal-horizon")?.detail.startsWith("Referenční den UTC: "+referenceDate+". "))
       return {...base,status:"blocked" as const,reason:"goal-reference-date-mismatch",result:null};
     selected={goal};
   }catch{return {...base,status:"blocked" as const,reason:"invalid-goal-report",result:null};}
 }
 const preview=buildUnifiedAnalysisPreview(plan.resolvedQuestion,referenceDate,selected,{scope:"goal",goalContext:cross?token:undefined});
 return {...base,status:preview.status,reason:preview.reason,result:preview.result};
}
