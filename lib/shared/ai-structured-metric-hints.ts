import {validLocalQuestion} from "./local-analysis.ts";
import {matchLocalMetricHints} from "./ai-local-answer.ts";

// Scoped combinations of specific semantic cues, not isolated keywords.
// Keep the original metric selector unchanged for earlier experiments.
// No inference of period, quantities, units, symbol or permissions.
// Structured-only named inflections. Do not change the legacy answer
// matcher, or infer a metric from a single generic noun.
const inflections:Readonly<Record<string,RegExp>>={
 "budget-income":/\bbeznych prijmu\b/u,
 "budget-gifts":/\bdaru\b/u,
 "portfolio-deposits":/\b(?:hrubych|celkovych) vkladu\b/u,
 "portfolio-profit":/\b(?:investicniho zisku|investicni ztraty)\b/u,
 "position-pnl":/\bnerealizovaneho (?:zisku|vysledku)\b/u,
 "goal-income":/\bciloveho (?:mesicniho )?prijmu\b/u,
 "goal-capital":/\b(?:potrebneho|ciloveho) kapitalu\b/u
};
export function matchStructuredNamedMetricHints(question:string,allowedIds:readonly string[]){
 const q=question.normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().replace(/ +/g," ");
 const explicit=new Set(matchLocalMetricHints(q,allowedIds));
 return allowedIds.filter(id=>explicit.has(id)||inflections[id]?.test(q));
}

const patterns:Readonly<Record<string,readonly RegExp[]>>={
 "budget-gross":[/\b(?:kolik|jaka castka|jaka suma)\b.{0,60}\b(?:celkem|celkove|dohromady)\b.{0,55}\b(?:pripsano|prijato|pribylo)\b.{0,60}\b(?:mimoradn\w* prijmov\w* slozk\w*|vcetne vsech prijm\w*)\b/u],
 "portfolio-net":[/\b(?:kolik|jaka castka|jaka suma)\b.{0,45}\bvlastn\w* (?:penez|prostredku|kapitalu)\b.{0,55}\bciste (?:dodal|vlozil|poslal)\b.{0,40}\bpo (?:odpoctu|odecteni) (?:vyberu|odtoku)\b/u],
 "portfolio-profit":[/\b(?:korunovy|penezni) vysledek investovani\b/u],
 "goal-rate":[/\brocni podil\b.{0,65}\b(?:nastavil|stanovil|deklaroval)\b.{0,25}\bk cerpani\b/u],
 "budget-expenses":[/\b(?:nakupy|spotreb[auy]|utratu)\b.{0,65}\b(?:po (?:odectu|zapocteni|zohledneni) vratek|po vratkach|ocisten[ay] o refundace)\b/u,/\b(?:kolik|jak[auy])\b.{0,45}\b(?:staly|stala|vysly|vysla)\b.{0,30}\b(?:nakupy|spotreba|utrata)\b/u],
 "budget-net":[/\b(?:castk[au]|prebytek|zbytek)\b.{0,55}\b(?:zbyla|zbyl|zbylo|zustala|zustal)\b.{0,35}\bpo (?:vydajich|utrate|spotrebe)\b/u,/\b(?:prebytek|zbytek)\b.{0,55}\b(?:po (?:zaplaceni|odecteni|odectu) (?:spotreby|vydaju|utraty))\b/u,/\b(?:kolik|jaka castka)\b.{0,40}\b(?:zbylo|zbyva|zustalo|zustava)\b.{0,45}\bpo (?:zaplaceni|odecteni) (?:vydaju|spotreby|utraty)\b/u],
 "portfolio-value":[/\bkolik\b.{0,30}\binvesticni majetek\b.{0,25}\b(?:celkem cenu|cenu celkem|hodnotu celkem)\b/u,/\b(?:ocenen[ayio]|oceneni|ocenene)\b.{0,55}\b(?:investicni ucty|investicnich uctu|vsechny investice)\b/u,/\b(?:investicni ucty|vsechny investice)\b.{0,55}\b(?:ocenen[ayio]|oceneni|ocenene)\b/u],
 "portfolio-rate":[/\b(?:procent|procentni|procentech|procento|%)\b.{0,50}\b(?:zhodnoceni|vynosnost|navratnost)\b.{0,50}\b(?:bez casoveho vazeni|prosty[m]? vypoctem|jednoduchym vypoctem)\b/u,/\b(?:proste|jednoduche) procentni (?:zhodnoceni|navratnost)\b/u],
 "position-quantity":[/\bkolik\b.{0,35}\b(?:podilu|jednotek|akcii|kusu)\b.{0,55}\b(?:mam|drzim|vlastnim|eviduji|je evidovano|je zaznamenano)\b/u],
 "position-pnl":[/\b(?:kolik|jaky|jak velky)\b.{0,55}\b(?:v minusu|v plusu|zisk|ztrata|vysledek)\b.{0,50}\b(?:otevrene|neuzavrene|drzene)\s+(?:drzbe|investici|pozici)\b/u,/\b(?:nezrealizovany|neuzavreny) (?:penezni )?(?:zisk|vysledek)\b/u],
 "goal-income":[/^(?:kolik penez|jakou castku) mesicne mam v cili nastaveno k cerpani[?.]?$/u,/\b(?:kolik|jakou castku)\b.{0,45}\bmesicne\b.{0,40}\bvyplacet\b.{0,40}\b(?:nastaveneho|ulozeneho|deklarovaneho) cile\b/u,/\bmesicni castka\b.{0,45}\b(?:ulozena|nastavena|deklarovana)\b.{0,30}\bjako cilovy prijem\b/u,/\b(?:kolik|jakou castku|jaka castka)\b.{0,50}\b(?:kazdy mesic|mesicne)\b.{0,50}\b(?:dostavat|cerpat|ziskavat)\b.{0,50}\b(?:ulozeneho|nastaveneho|deklarovaneho) (?:cile|planu)\b/u],
 "goal-capital":[/^(?:jak velky|jaky) kapital vyzaduje ulozeny financni cil[?.]?$/u,/\b(?:jak velky|kolik|jaky objem)\b.{0,25}\b(?:majetek|kapital|prostredku)\b.{0,35}\b(?:odpovida|vychazi|vyzaduje)\b.{0,60}\b(?:nastavenemu|deklarovanemu|ulozenemu)\b.{0,35}\b(?:prijmu|prijem)\b.{0,25}\b(?:sazbe|sazby|mire|miru)\b/u]
};
// Do not infer indirect paraphrases in an unresolved contrast. The caller
// uses this only for ordinary questions after the existing contrast parser.
export function matchStructuredMetricHints(question:unknown,allowedIds:readonly string[]){
 if(!validLocalQuestion(question)||new Set(allowedIds).size!==allowedIds.length||allowedIds.length>8)throw Error("Invalid structured metric hints");
 const q=question.normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase();
 const explicit=matchStructuredNamedMetricHints(question,allowedIds);
 // Indirect hints supplement only when no explicit metric is recognized.
 // This avoids silently adding an implied metric to a clear named request.
 if(explicit.length)return {ids:explicit,source:"explicit" as const,semanticVerified:false as const};
 // Preserve abstention on explicit alternatives/uncertainty and comparisons.
 if(/\b(?:nebo|anebo|ci|versus|oproti|porovnej|krome|vyjma|nevim)\b/u.test(q))return {ids:[],source:"none" as const,semanticVerified:false as const};
 const indirect=allowedIds.filter(id=>patterns[id]?.some(p=>p.test(q)));
 // This version supports only a single unambiguous indirect metric.
 return {ids:indirect.length===1?indirect:[],source:indirect.length===1?"paraphrase" as const:"none" as const,semanticVerified:false as const};
}


/** Resolve an ordinary coordinated request only if every independent
 * clause yields exactly one scoped metric. No implicit cross-clause
 * inheritance, negation, or period/unit changes. Preserve the old
 * explicit-first result when the structure cannot be resolved. */
export function matchComposedMetricHints(question:unknown,allowedIds:readonly string[]){
 const baseline=matchStructuredMetricHints(question,allowedIds);
 if(!validLocalQuestion(question))throw Error("Invalid composed question");
 const q=question.normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase();
 if(/\b(?:nebo|anebo|ci|versus|oproti|porovnej|krome|vyjma|nevim|nejen|nechci|nikoli|nikoliv)\b/u.test(q))return baseline;
 // Keep relative/dependent clauses attached to their noun. Do not split
 // phrases such as "částku, která mi zbyla po výdajích".
 const parts=q.split(/\s*,(?!\s*(?:kter\w*\b|co\b|ze\b|aby\b|pokud\b))\s*|\s+a\s+/u).map(p=>p.trim()).filter(Boolean);
 if(parts.length<2||parts.length>8||parts.some(p=>!validLocalQuestion(p)))return baseline;
 const proposals=parts.map(p=>matchStructuredMetricHints(p,allowedIds));
 if(proposals.some(p=>p.ids.length!==1)||!proposals.some(p=>p.source==="paraphrase"))return baseline;
 const selected=new Set(proposals.flatMap(p=>p.ids));
 // Never replace a baseline metric with a conflicting interpretation.
 if(baseline.ids.some(id=>!selected.has(id))||selected.size<2)return baseline;
 return {ids:allowedIds.filter(id=>selected.has(id)),source:"composed" as const,semanticVerified:false as const};
}
