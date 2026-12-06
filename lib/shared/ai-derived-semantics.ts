import {validLocalQuestion} from "./local-analysis.ts";
import {inspectQuestionPeriod,type MonthRange} from "./ai-question-parameters.ts";
import {inspectStructuredReadScope} from "./ai-structured-read-scope.ts";
import {parseBudgetAverageLanguage} from "./ai-compositional-budget-language.ts";
import {parseFinancialComparisonLanguage} from "./ai-compositional-comparison-language.ts";
import {parsePositionUnitLanguage,parseGoalProgressLanguage} from "./ai-compositional-position-goal-language.ts";

export type SemanticScope="budget"|"position"|"portfolio"|"goal";
export type DerivedFamily="monthly-average"|"unit-value"|"absolute-comparison"|"relative-comparison"|"goal-progress";
type MetricId="budget-gross"|"budget-expenses"|"budget-net"|"portfolio-value"|"portfolio-net"|"position-value"|"position-quantity"|"goal-capital";
type OperationId="budget-average-expenses"|"budget-average-gross"|"budget-average-net"|"position-value-per-unit"|"budget-recorded-comparison"|"portfolio-recorded-comparison"|"budget-relative-comparison"|"portfolio-relative-comparison"|"goal-capital-progress"|"goal-capital-remaining"|"goal-capital-surplus";
type Role="total"|"numerator"|"denominator"|"first"|"second"|"current"|"target";
type Operand={metricId:MetricId;scope:SemanticScope;unit:"CZK"|"quantity";role:Role};
type ResultUnit="CZK"|"percent"|"CZK/month"|"CZK/unit";
type Formula="closed-month-average"|"positive-quantity-ratio"|"signed-difference"|"relative-difference"|"capital-coverage"|"capital-gap"|"capital-surplus";
type Confirmation="ticker"|"goalContext";
type Draft={family:DerivedFamily;id:OperationId;operands:Operand[];unit:ResultUnit;formula:Formula;periodText:string|null;mentionedTicker:string|null;requiredConfirmations:Confirmation[];frameId:string};
const averageIds={expenses:"budget-average-expenses",gross:"budget-average-gross",net:"budget-average-net"} as const;
const averageMetrics={expenses:"budget-expenses",gross:"budget-gross",net:"budget-net"} as const;
const goalIds={progress:"goal-capital-progress",remaining:"goal-capital-remaining",surplus:"goal-capital-surplus"} as const;
const goalFormulas={progress:"capital-coverage",remaining:"capital-gap",surplus:"capital-surplus"} as const;
const metricScopes:Readonly<Record<MetricId,SemanticScope>>={"budget-gross":"budget","budget-expenses":"budget","budget-net":"budget","portfolio-value":"portfolio","portfolio-net":"portfolio","position-value":"position","position-quantity":"position","goal-capital":"goal"};
function operand(metricId:MetricId,role:Role):Operand{
 return {metricId,scope:metricScopes[metricId],unit:metricId==="position-quantity"?"quantity":"CZK",role};
}
function comparisonMetric(id:string):MetricId{
 if(id==="budget-gross"||id==="budget-expenses"||id==="portfolio-value"||id==="portfolio-net")return id;
 throw Error("Inconsistent comparison operand");
}
function collect(question:string):Draft[]{
 const matches:Draft[]=[];
 const a=parseBudgetAverageLanguage(question);
 if(a)matches.push({family:"monthly-average",id:averageIds[a.operand],operands:[operand(averageMetrics[a.operand],"total")],
   unit:"CZK/month",formula:"closed-month-average",periodText:a.periodText,mentionedTicker:null,requiredConfirmations:[],frameId:a.frameId});
 const p=parsePositionUnitLanguage(question);
 if(p)matches.push({family:"unit-value",id:"position-value-per-unit",operands:[operand("position-value","numerator"),operand("position-quantity","denominator")],
   unit:"CZK/unit",formula:"positive-quantity-ratio",periodText:null,mentionedTicker:p.mentionedTicker,requiredConfirmations:["ticker"],frameId:p.frameId});
 const c=parseFinancialComparisonLanguage(question);
 if(c){
   const relative=c.kind==="relative";
   const id:OperationId=c.pair==="budget"?(relative?"budget-relative-comparison":"budget-recorded-comparison"):(relative?"portfolio-relative-comparison":"portfolio-recorded-comparison");
   matches.push({family:relative?"relative-comparison":"absolute-comparison",id,
     operands:[operand(comparisonMetric(c.firstMetricId),"first"),operand(comparisonMetric(c.secondMetricId),relative?"denominator":"second")],
     unit:relative?"percent":"CZK",formula:relative?"relative-difference":"signed-difference",periodText:c.periodText,mentionedTicker:null,requiredConfirmations:[],frameId:c.frameId});
 }
 const g=parseGoalProgressLanguage(question);
 if(g)matches.push({family:"goal-progress",id:goalIds[g.operation],operands:[operand("portfolio-value","current"),operand("goal-capital","target")],
   unit:g.operation==="progress"?"percent":"CZK",formula:goalFormulas[g.operation],periodText:null,mentionedTicker:null,requiredConfirmations:["goalContext"],frameId:g.frameId});
 return matches;
}
type SemanticPeriod={kind:"explicit-month-range";range:MonthRange}|{kind:"recorded-snapshot";range:null};
/** A serializable, value-free meaning proposal, not executable input.
 * Identical financial intent has identical meaning across language frames.
 * Source order and denominator roles are preserved, not sorted.
 * Snapshot means the report's recorded value, not verified market time. */
export function interpretDerivedQuestion(question:unknown,referenceDate:string){
 if(!validLocalQuestion(question))throw Error("Invalid semantic question");
 inspectQuestionPeriod(question,referenceDate);
 const base={schema:"financeos-derived-semantics-v1" as const,referenceDate,
   financialDataRead:false as const,financialDataFetched:false as const,semanticVerified:false as const,
   executionAuthorized:false as const,modelUsed:false as const,requiresUserConfirmation:true as const};
 if(inspectStructuredReadScope(question).status==="unsupported-action")
   return {...base,status:"unsupported" as const,reason:"explicit-action" as const,meaning:null,language:null};
 const candidates=collect(question);
 if(candidates.length!==1)return {...base,status:"clarify" as const,reason:candidates.length?"ambiguous-operation" as const:"unrecognized-operation" as const,meaning:null,language:null};
 const m=candidates[0];
 const period=m.periodText?inspectQuestionPeriod(m.periodText,referenceDate):null;
 if(period&&(period.status!=="recognized"||!period.range))return {...base,status:"clarify" as const,reason:"unresolved-period" as const,meaning:null,language:null};
 const temporal:SemanticPeriod=period?.range?{kind:"explicit-month-range",range:{...period.range}}:{kind:"recorded-snapshot",range:null};
 const requiredReports=[...new Set(m.operands.map(o=>o.scope))];
 const meaning={operation:{family:m.family,id:m.id,formula:m.formula},operands:m.operands,resultUnit:m.unit,
   period:temporal,identity:{mentionedTicker:m.mentionedTicker,confirmed:false as const},
   requiredReports,requiredConfirmations:m.requiredConfirmations};
 return {...base,status:"review" as const,reason:null,meaning,language:{frameId:m.frameId,periodText:m.periodText}};
}
