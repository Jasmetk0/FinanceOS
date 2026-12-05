import {validLocalQuestion} from "./local-analysis.ts";

export type MonthRange={from:string;until:string}; // UTC calendar months, end exclusive.
type Period={status:"unspecified"|"recognized"|"clarify";range:MonthRange|null;reason:string};
type Unit="CZK"|"percent"|"quantity"|"percentage-points"|"EUR"|"USD";
type Units={status:"unspecified"|"recognized"|"clarify";requested:Unit[]};
const months=["leden|lednu|ledna","unor|unoru","brezen|breznu|brezna","duben|dubnu|dubna","kveten|kvetnu|kvetna","cerven|cervnu|cervna","cervenec|cervenci|cervence","srpen|srpnu|srpna","zari","rijen|rijnu|rijna","listopad|listopadu","prosinec|prosinci|prosince"];
const normalize=(q:string)=>q.normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase();
function monthIndex(value:string):number|null{
 const m=/^(\d{4})-(0[1-9]|1[0-2])$/.exec(value);
 if(!m||Number(m[1])<1900||Number(m[1])>2200)return null;
 return Number(m[1])*12+Number(m[2])-1;
}
function monthString(i:number){return String(Math.floor(i/12)).padStart(4,"0")+"-"+String(i%12+1).padStart(2,"0");}
function validReference(value:unknown):value is string{
 if(typeof value!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(value)||monthIndex(value.slice(0,7))===null)return false;
 const d=new Date(value+"T00:00:00Z");
 return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===value;
}
const unsure=(reason:string):Period=>({status:"clarify",range:null,reason});
const unspecified=():Period=>({status:"unspecified",range:null,reason:"no-explicit-period"});
function recognized(start:number,end:number):Period{
 if(start>=end||monthIndex(monthString(start))===null||monthIndex(monthString(end))===null)return unsure("invalid-range");
 return {status:"recognized",range:{from:monthString(start),until:monthString(end)},reason:"explicit-calendar-month-range"};
}
/** Recognize a single explicit calendar-month range. Reference date is
 * supplied by caller, never read from the machine or inferred from location.
 * No request to fetch data or permission to change period is produced. */
export function inspectQuestionPeriod(question:unknown,referenceDate:unknown):Period{
 if(!validLocalQuestion(question)||!validReference(referenceDate))throw Error("Invalid question period input");
 const q=normalize(question);
 const reference=monthIndex(referenceDate.slice(0,7))!;
 const year=Number(referenceDate.slice(0,4));
 // A comparison or exception may require two separate periods.
 if(/\b(?:oproti|versus|vs|ve srovnani|porovnej|krome|vyjma)\b/u.test(q))return unsure("comparison-or-exception");
 const found:{start:number;end:number}[]=[];
 const used:{start:number;end:number}[]=[];
 const add=(m:RegExpMatchArray,start:number|null,end:number|null)=>{
   if(start===null||end===null||!Number.isInteger(start)||!Number.isInteger(end)||start>=end)throw Error("Invalid period expression");
   const index=m.index!;
   found.push({start,end});used.push({start:index,end:index+m[0].length});
 };
 const overlaps=(m:RegExpMatchArray)=>used.some(r=>m.index!<r.end&&m.index!+m[0].length>r.start);
 try{
   for(const m of q.matchAll(/\bod\s+(\d{4}-\d{2})\s+do\s+(\d{4}-\d{2})(?![\d-])/gu)){
     const a=monthIndex(m[1]),b=monthIndex(m[2]);add(m,a,b===null?null:b+1);
   }
   for(const m of q.matchAll(/(?<![\d-])\d{4}-\d{2}(?![\d-])/gu)){
     if(overlaps(m))continue;const i=monthIndex(m[0]);add(m,i,i===null?null:i+1);
   }
   for(const [i,names] of months.entries()){
     for(const m of q.matchAll(new RegExp("\\b(?:"+names+")\\s+(\\d{4})\\b","gu"))){
       if(overlaps(m))continue;const start=Number(m[1])*12+i;add(m,start,start+1);
     }
   }
   for(const m of q.matchAll(/\b(?:za\s+rok|v\s+roce|roku|rok)\s+(\d{4})\b/gu)){
     if(overlaps(m))continue;const start=Number(m[1])*12;add(m,start,start+12);
   }
   for(const m of q.matchAll(/\b(?:za\s+)?(?:(?:poslednich|uplynulych)\s+(\d{1,3})\s+(?:uzavrenych|ukoncenych)\s+mesicu|(?:posledni|uplynule)\s+(\d{1,3})\s+(?:uzavrene|ukoncene)\s+mesice)\b/gu)){
     const n=Number(m[1]??m[2]);if(n<1||n>120)return unsure("invalid-month-count");add(m,reference-n,reference);
   }
   for(const m of q.matchAll(/\b(?:minuly|predchozi)\s+mesic\b/gu))add(m,reference-1,reference);
   for(const m of q.matchAll(/\b(?:tento|aktualni)\s+mesic\b/gu))add(m,reference,reference+1);
   for(const m of q.matchAll(/\b(?:minuly|lonsky|predchozi)\s+rok\b|\bloni\b/gu))add(m,(year-1)*12,year*12);
   for(const m of q.matchAll(/\b(?:tento|letosni|aktualni)\s+rok\b|\bletos\b/gu))add(m,year*12,(year+1)*12);
 }catch{return unsure("invalid-period-expression");}
 const remainder=q.split("").map((ch,i)=>used.some(r=>i>=r.start&&i<r.end)?" ":ch).join("");
 // Do not mistake days, unqualified months, rolling intervals or years in
 // remaining text for a resolved period. A year-shaped amount may also
 // produce clarification rather than silently choosing the wrong time.
 if(/\b(?:dnes|vcera|zitra|tyden|tydny|tydnu|mesic|mesice|mesicu|rok|roky|let|ctvrtleti|od|do|poslednich|uplynulych|predloni|historicky|dosud)\b|\b(?:19|20|21|22)\d{2}\b|\d{1,2}\.\s*\d{1,2}\./u.test(remainder)||
    months.some(n=>new RegExp("\\b(?:"+n+")\\b","u").test(remainder)))return unsure("unresolved-period");
 if(!found.length)return unspecified();
 if(/\b(?:ne|nikoli|nikoliv|nechci|nezajima|mimo|bez|vynech)\b/u.test(q))return unsure("negated-or-excluded-period");
 if(found.length!==1)return unsure("multiple-periods");
 return recognized(found[0].start,found[0].end);
}
/** Only explicit unit markers, not metric identification or FX conversion. */
export function inspectQuestionUnits(question:unknown):Units{
 if(!validLocalQuestion(question))throw Error("Invalid unit input");
 const q=normalize(question);
 const patterns:Record<Unit,RegExp>={
   "CZK":/\b(?:kc|czk|v korunach|korunach|korun|koruny)\b/u,
   "percent":/%|\b(?:procent|procentech|procenta|procentni|procento)\b/u,
   "quantity":/\b(?:ks|kusu|kusy|jednotek|podilu)\b/u,
   "percentage-points":/\b(?:procentni(?:ch)? bod(?:u|y|ech)?|p\s*\.\s*b\s*\.)/u,
   "EUR":/€|\b(?:eur|eurech|euru)\b/u,
   "USD":/\$|\b(?:usd|dolarech|dolaru)\b/u
 };
 // Remove explicit percentage-point phrases from percent scan. They are
 // different quantities, not synonyms for a percentage.
 const percentText=q.replace(new RegExp(patterns["percentage-points"].source,"gu")," ");
 const requested=(Object.keys(patterns) as Unit[]).filter(unit=>patterns[unit].test(unit==="percent"?percentText:q));
 const unsupported=requested.some(unit=>unit==="EUR"||unit==="USD"||unit==="percentage-points")||/\b(?:gbp|chf|jpy|btc|librach|jenech)\b|[£¥]/u.test(q);
 return {status:unsupported||(requested.length>0&&/\b(?:ne|nikoli|nikoliv|nechci|vynech)\b/u.test(q))?"clarify":requested.length?"recognized":"unspecified",requested};
}
export function inspectQuestionParameters(question:unknown,referenceDate:unknown){
 return {schema:"financeos-question-parameters-v1" as const,period:inspectQuestionPeriod(question,referenceDate),
   units:inspectQuestionUnits(question),semanticVerified:false as const,executionAuthorized:false as const};
}
export function compareRequestedPeriod(period:Period,coverage:MonthRange|null){
 if(period.status==="clarify")return "clarify" as const;
 if(period.status==="unspecified")return "unspecified" as const;
 if(!period.range||!coverage)return "unknown-coverage" as const;
 const from=monthIndex(coverage.from),until=monthIndex(coverage.until);
 if(from===null||until===null||from>=until)throw Error("Invalid evidence coverage");
 // Even a larger coverage interval must not masquerade as an exact
 // requested aggregate. No filtering, interpolation or recomputation.
 return coverage.from===period.range.from&&coverage.until===period.range.until?"exact-range" as const:"different-range" as const;
}
