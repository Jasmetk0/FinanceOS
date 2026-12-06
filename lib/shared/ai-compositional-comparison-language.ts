import {validLocalQuestion} from "./local-analysis.ts";
import {normalizeFinancialLanguage,splitExplicitClosedMonthSuffix} from "./ai-compositional-budget-language.ts";

type Kind="absolute"|"relative";
type Scope="budget"|"portfolio";
type Case="nominative"|"instrumental"|"genitive"|"dative";
type Operand={id:string;scope:Scope;reverse:boolean;number:"singular"|"plural";forms:Readonly<Record<Case,readonly string[]>>};
const operands:readonly Operand[]=[
 {id:"budget-gross",scope:"budget",reverse:false,number:"plural",forms:{nominative:["celkove prijmy"],instrumental:["celkovymi prijmy"],genitive:["celkovych prijmu"],dative:["celkovym prijmum"]}},
 {id:"budget-expenses",scope:"budget",reverse:true,number:"plural",forms:{nominative:["ciste vydaje"],instrumental:["cistymi vydaji"],genitive:["cistych vydaju"],dative:["cistym vydajum"]}},
 {id:"portfolio-value",scope:"portfolio",reverse:false,number:"singular",forms:{nominative:["hodnota portfolia","evidovana hodnota portfolia"],instrumental:["hodnotou portfolia","evidovanou hodnotou portfolia"],genitive:["hodnoty portfolia","evidovane hodnoty portfolia"],dative:["hodnote portfolia","evidovane hodnote portfolia"]}},
 {id:"portfolio-net",scope:"portfolio",reverse:true,number:"plural",forms:{nominative:["ciste vklady"],instrumental:["cistymi vklady"],genitive:["cistych vkladu"],dative:["cistym vkladum"]}}
];
type Frame={id:string;kind:Kind;prefix:string;connector:string;leftCase:Case;rightCase:Case;leftNumber?:Operand["number"]};
const frames:readonly Frame[]=[
 {id:"absolute-between",kind:"absolute",prefix:"jaky je rozdil mezi ",connector:" a ",leftCase:"instrumental",rightCase:"instrumental"},
 {id:"absolute-czk-between",kind:"absolute",prefix:"jaky je korunovy rozdil mezi ",connector:" a ",leftCase:"instrumental",rightCase:"instrumental"},
 {id:"absolute-show",kind:"absolute",prefix:"uved korunovy rozdil mezi ",connector:" a ",leftCase:"instrumental",rightCase:"instrumental"},
 {id:"absolute-differs",kind:"absolute",prefix:"o kolik kc se lisi ",connector:" od ",leftCase:"nominative",rightCase:"genitive"},
 {id:"absolute-differs-words",kind:"absolute",prefix:"o kolik korun se lisi ",connector:" od ",leftCase:"nominative",rightCase:"genitive"},
 {id:"absolute-versus",kind:"absolute",prefix:"jaky korunovy rozdil ma ",connector:" oproti ",leftCase:"nominative",rightCase:"dative",leftNumber:"singular"},
 {id:"absolute-versus-plural",kind:"absolute",prefix:"jaky korunovy rozdil maji ",connector:" oproti ",leftCase:"nominative",rightCase:"dative",leftNumber:"plural"},
 {id:"relative-against",kind:"relative",prefix:"jaky je relativni rozdil ",connector:" vuci ",leftCase:"genitive",rightCase:"dative"},
 {id:"relative-percent-against",kind:"relative",prefix:"jaky je procentni rozdil ",connector:" vuci ",leftCase:"genitive",rightCase:"dative"},
 {id:"relative-percent-relation",kind:"relative",prefix:"jaky je procentni rozdil ",connector:" ve vztahu k ",leftCase:"genitive",rightCase:"dative"},
 {id:"relative-show",kind:"relative",prefix:"uved relativni rozdil ",connector:" vuci ",leftCase:"genitive",rightCase:"dative"},
 ...["je","jsou"].flatMap(verb=>["vyssi","nizsi"].map(adjective=>({id:"relative-direction-"+verb+"-"+adjective,kind:"relative" as const,prefix:"o kolik procent "+verb+" ",connector:" "+adjective+" nez ",leftCase:"nominative" as const,rightCase:"nominative" as const,leftNumber:verb==="je"?"singular" as const:"plural" as const})))
];
type Match={kind:Kind;pair:Scope;reverse:boolean;periodText:string|null;frameId:string;firstMetricId:string;secondMetricId:string};
function makeMatch(kind:Kind,left:Operand,right:Operand,periodText:string|null,frameId:string):Match|null{
 if(left.scope!==right.scope||left.id===right.id||(left.scope==="budget")!==(periodText!==null))return null;
 return {kind,pair:left.scope,reverse:left.reverse,periodText,frameId,firstMetricId:left.id,secondMetricId:right.id};
}
/** A closed grammar of ordered operands and explicitly typed frames.
 * A relative result always uses the second named operand as denominator.
 * Directional wording is interpreted as signed A-minus-B, not as proof
 * that A is actually larger/smaller. No reports or calculations here. */
export function parseFinancialComparisonLanguage(question:unknown){
 if(!validLocalQuestion(question))throw Error("Invalid comparison language input");
 const q=normalizeFinancialLanguage(question);
 const period=splitExplicitClosedMonthSuffix(q);
 const body=period?period.body:q.replace(/[?.]$/u,"");
 const periodText=period?.periodText??null;
 const matches:Match[]=[];
 for(const frame of frames){
   if(!body.startsWith(frame.prefix))continue;
   const parts=body.slice(frame.prefix.length).split(frame.connector);
   if(parts.length!==2)continue;
   for(const left of operands)for(const right of operands){
     if(frame.leftNumber&&left.number!==frame.leftNumber)continue;
     if(!left.forms[frame.leftCase].includes(parts[0])||!right.forms[frame.rightCase].includes(parts[1]))continue;
     const m=makeMatch(frame.kind,left,right,periodText,frame.id);
     if(m)matches.push(m);
   }
 }
 // Preserve the established verb-first budget construction. It has no
 // connector, so consume both exact phrases rather than guess a split.
 const directional=/^o kolik (?:kc|korun) (?:prevysuji|presahuji) (.+)$/u.exec(body);
 if(directional)for(const left of operands.filter(o=>o.scope==="budget"))for(const right of operands.filter(o=>o.scope==="budget")){
   if(!left.forms.nominative.some(a=>right.forms.nominative.some(b=>directional[1]===a+" "+b)))continue;
   const m=makeMatch("absolute",left,right,periodText,"absolute-verb-first");
   if(m)matches.push(m);
 }
 if(matches.length!==1)return null;
 const match=matches[0];
 return {schema:"financeos-comparison-language-v1" as const,...match,
   baselineMetricId:match.kind==="relative"?match.secondMetricId:null,
   financialDataRead:false as const,semanticVerified:false as const,executionAuthorized:false as const};
}
