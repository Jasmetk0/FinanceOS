import {validLocalQuestion} from "./local-analysis.ts";

export type BudgetAverageOperand="expenses"|"gross"|"net";
export const normalizeFinancialLanguage=(q:string)=>q.normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().replace(/ +/g," ");

// A suffix must be fully consumed. Never erase unknown words to force a
// match. Date validity and exact recorded coverage belong to the existing
// period/evidence validators, not the lexical parser.
export function splitExplicitClosedMonthSuffix(normalized:string){
 const m=/^(.+?) (od \d{4}-\d{2} do \d{4}-\d{2}|za (?:posledni|uplynule) [1-3] (?:uzavrene|ukoncene) mesice|za (?:poslednich|uplynulych) [1-3] (?:uzavrenych|ukoncenych) mesicu|za (?:minuly|predchozi) mesic)[?.]?$/u.exec(normalized);
 return m?{body:m[1],periodText:m[2]}:null;
}
type GrammaticalCase="nominative"|"genitive";
const lexicon:Readonly<Record<BudgetAverageOperand,Readonly<Record<GrammaticalCase,readonly string[]>>>>={
 expenses:{nominative:["vydaje","ciste vydaje"],genitive:["vydaju","cistych vydaju"]},
 gross:{nominative:["celkove prijmy"],genitive:["celkovych prijmu"]},
 net:{nominative:["ciste cash flow"],genitive:["cisteho cash flow"]}
};
type Frame={id:string;prefix:string;suffix:string;grammaticalCase:GrammaticalCase};
const frames:readonly Frame[]=[
 {id:"average-adjective",prefix:"prumerne mesicni ",suffix:"",grammaticalCase:"nominative"},
 {id:"average-imperative",prefix:"uved prumerne mesicni ",suffix:"",grammaticalCase:"nominative"},
 {id:"average-noun",prefix:"mesicni prumer ",suffix:"",grammaticalCase:"genitive"},
 {id:"average-amount",prefix:"kolik cini mesicni prumer ",suffix:"",grammaticalCase:"genitive"},
 {id:"average-question",prefix:"jaky je mesicni prumer ",suffix:"",grammaticalCase:"genitive"},
 {id:"average-past",prefix:"jaky byl prumer ",suffix:" za mesic",grammaticalCase:"genitive"},
 {id:"average-past-alternate",prefix:"jaka byl prumer ",suffix:" za mesic",grammaticalCase:"genitive"},
 {id:"average-postfix",prefix:"jake byly ",suffix:" v mesicnim prumeru",grammaticalCase:"nominative"}
];
// Preserve the previously supported idiomatic constructions without
// pretending that arbitrary verbs or synonyms identify the same operand.
const idioms:readonly {operand:BudgetAverageOperand;id:string;pattern:RegExp}[]=[
 {operand:"expenses",id:"spent-per-month",pattern:/^kolik jsem v prumeru mesicne (?:utratil|utratila|vydal|vydala)$/u},
 {operand:"net",id:"remaining-per-month",pattern:/^kolik korun mesicne v prumeru (?:zbyvalo|zbylo) z cisteho cash flow$/u},
 {operand:"net",id:"flow-per-month",pattern:/^jake ciste cash flow pripada prumerne na mesic$/u}
];

/** Composes a monthly-average frame, one exact metric phrase and an
 * explicit period. Reports, confirmations and calculations are absent.
 * Future, gapped or mismatched coverage is still checked downstream. */
export function parseBudgetAverageLanguage(question:unknown){
 if(!validLocalQuestion(question))throw Error("Invalid budget average language input");
 const parts=splitExplicitClosedMonthSuffix(normalizeFinancialLanguage(question));
 if(!parts)return null;
 const matches:{operand:BudgetAverageOperand;frameId:string;operandText:string}[]=[];
 for(const frame of frames){
   if(!parts.body.startsWith(frame.prefix)||!parts.body.endsWith(frame.suffix))continue;
   const end=parts.body.length-frame.suffix.length;
   if(end<=frame.prefix.length)continue;
   const operandText=parts.body.slice(frame.prefix.length,end);
   for(const operand of Object.keys(lexicon) as BudgetAverageOperand[]){
     if(lexicon[operand][frame.grammaticalCase].includes(operandText))
       matches.push({operand,frameId:frame.id,operandText});
   }
 }
 for(const idiom of idioms)if(idiom.pattern.test(parts.body))
   matches.push({operand:idiom.operand,frameId:idiom.id,operandText:parts.body});
 if(matches.length!==1)return null;
 return {schema:"financeos-budget-average-language-v1" as const,operation:"monthly-average" as const,
   ...matches[0],periodText:parts.periodText,semanticVerified:false as const,
   executionAuthorized:false as const,financialDataRead:false as const};
}
