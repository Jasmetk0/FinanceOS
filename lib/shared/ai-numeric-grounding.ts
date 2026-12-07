import type {LocalFinding} from "../shared/local-analysis.ts";

/** Conservative lexical guard for explicit financial amount/percentage tokens.
 * Not a semantic verifier: a supported number can still be attributed wrongly.
 * No external model, profile, conversation, question or other data is consulted. */
const unit=String.raw`(?:Kč|CZK|EUR|USD|GBP|CHF|PLN|€|\$|£|%|procentních\s+bodů|procentní\s+body|procentního\s+bodu|procent(?:a|o|em)?)`;
const number=String.raw`[+-]?(?:\d{1,3}(?:[ \u00a0\u202f]\d{3})+|\d+)(?:[,.]\d+)?`;
const suffix=()=>new RegExp(String.raw`(?<![\p{L}\d.,+\-])(${number})\s*(${unit})(?![\p{L}\d])`,"giu");
const prefix=()=>new RegExp(String.raw`(?<![\p{L}\d])(?:([+-])\s*)?(€|\$|£|CZK|EUR|USD|GBP|CHF|PLN)\s*(${number})(?![\p{L}\d.,])`,"giu");
const scale=()=>new RegExp(String.raw`\d\s*(?:tis\.?|tisíc(?:e|ů)?|mil\.?|milion(?:y|ů)?|miliard(?:a|y|u)?|mld\.?|k|m|bn)\s*(?:${unit})(?![\p{L}\d])`,"giu");
type Token={value:string;unit:string};
function canonicalUnit(raw:string){
 const key=raw.toLowerCase().replace(/\s+/g," ");
 if(key==="kč"||key==="czk")return "CZK";
 if(key==="€"||key==="eur")return "EUR";
 if(key==="$"||key==="usd")return "USD";
 if(key==="£"||key==="gbp")return "GBP";
 if(key.includes("bod"))return "percentage-point";
 if(key==="%"||key.startsWith("procent"))return "percent";
 return key.toUpperCase();
}
export function canonicalFinancialDecimal(raw:string):string|null{
 const value=raw.replace(/[ \u00a0\u202f]/g,"").replace(",",".");
 if(!/^[+-]?\d+(?:\.\d+)?$/.test(value)||value.length>60)return null;
 const negative=value.startsWith("-");
 const [whole,fraction=""]=value.replace(/^[+-]/,"").split(".");
 const integer=whole.replace(/^0+(?=\d)/,""),decimal=fraction.replace(/0+$/,"");
 return (negative&&(integer!=="0"||decimal)?"-":"")+integer+(decimal?"."+decimal:"");
}
function extract(text:string){
 const normalized=text.normalize("NFC").replace(/\u2212/g,"-");
 const tokens:Token[]=[];
 let unsupportedNotation=scale().test(normalized);
 for(const m of normalized.matchAll(suffix())){
   const value=canonicalFinancialDecimal(m[1]);
   if(value===null){unsupportedNotation=true;continue;}
   tokens.push({value,unit:canonicalUnit(m[2])});
 }
 for(const m of normalized.matchAll(prefix())){
   if(m[1]&&/^[+-]/.test(m[3])){unsupportedNotation=true;continue;}
   const value=canonicalFinancialDecimal((m[1]??"")+m[3]);
   if(value===null){unsupportedNotation=true;continue;}
   tokens.push({value,unit:canonicalUnit(m[2])});
 }
 return {tokens,unsupportedNotation};
}
const tokenKey=(t:Token)=>JSON.stringify([t.unit,t.value]);
export function inspectFinancialNumberGrounding(summary:string,evidence:readonly LocalFinding[]){
 const supported=new Set(evidence.filter(f=>f.status!=="unavailable").flatMap(f=>{
   const extracted=extract(f.detail);
   // Do not infer the magnitude of abbreviated source values.
   return extracted.unsupportedNotation?[]:extracted.tokens.map(tokenKey);
 }));
 const claimed=extract(summary);
 const unsupported=claimed.tokens.filter(t=>!supported.has(tokenKey(t)));
 return {schema:"financeos-financial-number-grounding-v1" as const,passed:!claimed.unsupportedNotation&&!unsupported.length,
         checkedCount:claimed.tokens.length,unsupportedCount:unsupported.length,unsupportedNotation:claimed.unsupportedNotation,
         semanticVerified:false as const};
}

/** Shared suffix-quantity grammar; the metric guard binds only this explicit
 * notation, not arbitrary natural-language quantities. */
export const financialSuffixQuantityPattern=String.raw`(?:${number})\s*(?:${unit})(?![\p{L}\d])`;
export function canonicalFinancialSuffixQuantity(raw:string):string|null{
 const match=new RegExp(String.raw`^(${number})\s*(${unit})$`,"iu").exec(raw.normalize("NFC").replace(/\u2212/g,"-"));
 if(!match)return null;
 const value=canonicalFinancialDecimal(match[1]);
 return value===null?null:tokenKey({value,unit:canonicalUnit(match[2])});
}
