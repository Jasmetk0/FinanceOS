import {validLocalQuestion} from "./local-analysis.ts";
import {normalizeFinancialLanguage} from "./ai-compositional-budget-language.ts";

const unitForms=[
 {id:"share",forms:["jednu akcii"]},
 {id:"piece",forms:["jeden kus"]},
 {id:"fraction",forms:["jeden podíl","jeden podil"]},
 {id:"unit",forms:["jednu jednotku"]}
] as const;
type PositionFrame={id:string;prefix:RegExp;connector:RegExp};
// Do not normalize the entire question: preserve raw ASCII ticker bytes.
// Anchored frame components consume the complete request.
const positionFrames:readonly PositionFrame[]=[
 {id:"position-value",prefix:/^(?:evidovan[áa] )?hodnota pozice$/iu,connector:/^(?:(?:přepočten[áa]|prepocten[áa]|přepočítan[áa]|prepocitan[áa]) )?na$/iu},
 {id:"position-question",prefix:/^jak[áa] (?:evidovan[áa] )?hodnota pozice$/iu,connector:/^p[rř]ipad[áa] na$/iu},
 {id:"position-czk",prefix:/^kolik (?:k[čc]|korun) z (?:evidovan[ée] )?hodnoty pozice$/iu,connector:/^p[rř]ipad[áa] na$/iu},
 {id:"position-show",prefix:/^uve[ďd] (?:evidovanou )?hodnotu pozice$/iu,connector:/^na$/iu}
];
/** Exact positional identity is only a mention, never a confirmation. */
export function parsePositionUnitLanguage(question:unknown){
 if(!validLocalQuestion(question))throw Error("Invalid position unit language input");
 const q=question.replace(/ +/g," ").replace(/[?.]$/u,"");
 const words=q.split(" ");
 const unitText=words.slice(-2).join(" ").toLowerCase();
 const unit=unitForms.find(u=>u.forms.some(f=>f===unitText));
 if(!unit)return null;
 const body=words.slice(0,-2);
 const matches:{frameId:string;mentionedTicker:string|null}[]=[];
 for(const frame of positionFrames){
   // Test each possible frame boundary; neither unknown words nor
   // multiple ticker tokens can be dropped to make a match.
   for(let i=1;i<body.length;i++){
     if(!frame.prefix.test(body.slice(0,i).join(" ")))continue;
     for(const hasTicker of [false,true]){
       const raw=hasTicker?body[i]:null;
       if(hasTicker&&(!raw||!/^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$/.test(raw)))continue;
       if(!frame.connector.test(body.slice(i+Number(hasTicker)).join(" ")))continue;
       matches.push({frameId:frame.id,mentionedTicker:raw?.toUpperCase()??null});
     }
   }
 }
 if(matches.length!==1)return null;
 return {schema:"financeos-position-unit-language-v1" as const,operation:"unit-value" as const,
   ...matches[0],unitForm:unit.id,financialDataRead:false as const,semanticVerified:false as const,executionAuthorized:false as const};
}

export type GoalProgressOperation="progress"|"remaining"|"surplus";
type GoalCase="genitive"|"dative"|"instrumental"|"accusative";
type PortfolioCase="nominative"|"genitive"|"instrumental"|"locative"|"accusative";
const goalForms:Readonly<Record<GoalCase,readonly string[]>>={
 genitive:["kapitaloveho cile","potrebneho kapitalu","ciloveho kapitalu","cile"],
 dative:["kapitalovemu cili","potrebnemu kapitalu","cilovemu kapitalu"],
 instrumental:["kapitalovym cilem","potrebnym kapitalem","cilovym kapitalem","cilem"],
 accusative:["kapitalovy cil","potrebny kapital","cilovy kapital"]
};
const portfolioForms:Readonly<Record<PortfolioCase,readonly string[]>>={
 nominative:["evidovana hodnota portfolia","evidovana hodnota investicniho portfolia"],
 genitive:["evidovane hodnoty portfolia","evidovane hodnoty investicniho portfolia"],
 instrumental:["evidovanou hodnotou portfolia","evidovanou hodnotou investicniho portfolia","hodnotou portfolia"],
 locative:["evidovane hodnote portfolia","evidovane hodnote investicniho portfolia"],
 accusative:["evidovanou hodnotu portfolia","evidovanou hodnotu investicniho portfolia"]
};
type GoalFrame={id:string;operation:GoalProgressOperation;template:string;goalCase:GoalCase;portfolioCase:PortfolioCase};
const goalFrames:readonly GoalFrame[]=[
 {id:"goal-coverage",operation:"progress",template:"kolik procent {goal} pokryva {portfolio}",goalCase:"genitive",portfolioCase:"nominative"},
 {id:"goal-share",operation:"progress",template:"jakou procentni cast {goal} predstavuje {portfolio}",goalCase:"genitive",portfolioCase:"nominative"},
 {id:"goal-percentage",operation:"progress",template:"jake je procentualni pokryti {goal} {portfolio}",goalCase:"genitive",portfolioCase:"instrumental"},
 {id:"goal-portion",operation:"progress",template:"kolik procent {goal} tvori {portfolio}",goalCase:"genitive",portfolioCase:"nominative"},
 {id:"goal-personal-portion",operation:"progress",template:"kolik procent meho {goal} tvori {portfolio}",goalCase:"genitive",portfolioCase:"nominative"},
 {id:"goal-gap",operation:"remaining",template:"kolik kapitalu chybi do {goal} pri {portfolio}",goalCase:"genitive",portfolioCase:"locative"},
 {id:"goal-remaining",operation:"remaining",template:"jaky kapital zbyva do {goal} pri {portfolio}",goalCase:"genitive",portfolioCase:"locative"},
 {id:"goal-gap-czk",operation:"remaining",template:"kolik kc mi schazi do {goal}, kdyz pocitam {portfolio}",goalCase:"genitive",portfolioCase:"accusative"},
 {id:"goal-gap-korun",operation:"remaining",template:"kolik korun mi schazi do {goal}, kdyz pocitam {portfolio}",goalCase:"genitive",portfolioCase:"accusative"},
 {id:"goal-gap-difference",operation:"remaining",template:"jaka castka jeste chybi k {goal} po odecteni {portfolio}",goalCase:"dative",portfolioCase:"genitive"},
 {id:"goal-excess",operation:"surplus",template:"kolik kapitalu je nad {goal} pri {portfolio}",goalCase:"instrumental",portfolioCase:"locative"},
 {id:"goal-surplus",operation:"surplus",template:"jaky je prebytek kapitalu nad {goal} pri {portfolio}",goalCase:"instrumental",portfolioCase:"locative"},
 {id:"goal-exceeds-czk",operation:"surplus",template:"o kolik kc {portfolio} prekracuje {goal}",goalCase:"accusative",portfolioCase:"nominative"},
 {id:"goal-exceeds-korun",operation:"surplus",template:"o kolik korun {portfolio} prekracuje {goal}",goalCase:"accusative",portfolioCase:"nominative"}
];
/** Two explicit operands, one operation frame, no implicit future date
 * or forecast. The goal report and portfolio report still need the
 * separately declared shared comparison context. */
export function parseGoalProgressLanguage(question:unknown){
 if(!validLocalQuestion(question))throw Error("Invalid goal language input");
 const q=normalizeFinancialLanguage(question).replace(/[?.]$/u,"");
 const matches:{operation:GoalProgressOperation;frameId:string;goalText:string;portfolioText:string}[]=[];
 for(const frame of goalFrames){
   for(const goalText of goalForms[frame.goalCase])for(const portfolioText of portfolioForms[frame.portfolioCase]){
     if((goalText==="cile"||goalText==="cilem")&&!["goal-gap","goal-remaining","goal-excess","goal-surplus"].includes(frame.id))continue;
     if(frame.template.replace("{goal}",goalText).replace("{portfolio}",portfolioText)!==q)continue;
     matches.push({operation:frame.operation,frameId:frame.id,goalText,portfolioText});
   }
 }
 if(matches.length!==1)return null;
 return {schema:"financeos-goal-progress-language-v1" as const,...matches[0],
   portfolioMetricId:"portfolio-value" as const,goalMetricId:"goal-capital" as const,
   financialDataRead:false as const,semanticVerified:false as const,executionAuthorized:false as const};
}
