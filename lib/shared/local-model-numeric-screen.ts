/** Conservative literal-number screen for untrusted model prose.
 * This is not a fact checker: it cannot establish context, attribution,
 * direction of comparison, truth, or quantities written in words.
 * Only approved evidence details are eligible, never timestamps,
 * question text, IDs, model tags or instructions.
 */
const NUMBER=/[+\-−]?(?:[0-9]{1,3}(?:[ \u00a0\u202f][0-9]{3})+|[0-9]+)(?:[,.][0-9]+)?(?:[ \u00a0\u202f]*(?:%|Kč|CZK|procent(?:a|o|em|ům|ní)?)(?![\p{L}\p{N}]))?/giu;
function tokens(text:string){
 const normalized=text.normalize("NFC");
 // Reject other numeric scripts and numeric glyphs rather than guessing.
 if(/[^\x00-\x7f]/u.test(normalized)&&Array.from(normalized).some(c=>/\p{N}/u.test(c)&&!/[0-9]/.test(c)))return null;
 const result:string[]=[];
 for(const m of normalized.matchAll(NUMBER)){
   const raw=m[0].toLocaleLowerCase("cs-CZ");
   const unit=raw.endsWith("%")||/procent[a-záíů]*$/u.test(raw)?"%":/(?:kč|czk)$/u.test(raw)?"CZK":"";
   const value=raw.replace(/(?:%|kč|czk|procent[a-záíů]*)$/u,"").replace(/[ \u00a0\u202f]/g,"").replace("−","-").replace(",",".");
   // Canonical decimal spelling, without floating-point rounding.
   const [whole,fraction=""]=value.split(".");
   const sign=whole.startsWith("-")?"-":whole.startsWith("+")?"+":"";
   const integer=whole.replace(/^[+-]/,"").replace(/^0+(?=\d)/,"");
   const decimal=fraction.replace(/0+$/,"");
   result.push(sign+integer+(decimal?"."+decimal:"")+"|"+unit);
 }
 return result;
}
export function screenApprovedModelNumbers(summary:string,evidence:readonly {detail:string}[]){
 if(typeof summary!=="string"||!summary.trim()||summary.length>1200||!evidence.length||evidence.length>5)return false;
 const allowed=new Set<string>();
 for(const e of evidence){
   if(typeof e.detail!=="string"||e.detail.length>2048)return false;
   const values=tokens(e.detail);
   if(!values)return false;
   for(const v of values)allowed.add(v);
 }
 const actual=tokens(summary);
 return actual!==null&&actual.every(v=>allowed.has(v));
}
export class UnsupportedModelNumberError extends Error{
 constructor(){super("Unverified numeric literal in model interpretation");this.name="UnsupportedModelNumberError";}
}
