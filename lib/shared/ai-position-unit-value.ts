import {validLocalQuestion} from "./local-analysis.ts";
import {parsePositionSymbol} from "./ai-position-evidence.ts";
import {inspectPositionQuestionIdentity} from "./ai-position-question-identity.ts";
import {inspectQuestionPeriod} from "./ai-question-parameters.ts";
import {buildStructuredAnswerPreview} from "./ai-structured-answer.ts";

const route={summary:"intent-routing-v1",evidenceIds:["position"]};
const caveats=[
 "Jde o evidovanou hodnotu pozice dělenou evidovaným množstvím stejné identity aktiva.",
 "Výsledek nemusí odpovídat aktuální tržní ceně ani průměrné nákupní ceně. Vychází ze zobrazené přesnosti evidovaných hodnot."
];
const metric={id:"position-value-per-unit",sourceMetricIds:["position-value","position-quantity"],label:"Evidovaná hodnota na jeden kus",unit:"CZK/unit" as const,origin:"calculated" as const,formula:"canonical-position-value / canonical-positive-quantity" as const};
const maxCents=9007199254740991n;

function decimal(raw:string,maxScale:number){
 if(!/^\d{1,15}(?:\.\d{1,12})?$/.test(raw))return null;
 const [whole,fraction=""]=raw.split(".");
 if(fraction.length>maxScale)return null;
 return {integer:BigInt(whole+fraction),scale:fraction.length};
}

/** Exact division of displayed source values. Round once to haléře;
 * reject negative amounts, nonpositive quantities and excessive output. */
function divideValue(value:string,quantity:string){
 const v=decimal(value,2),q=decimal(quantity,12);
 if(!v||!q||q.integer===0n)return null;
 const numerator=v.integer*10n**BigInt(q.scale+2);
 const denominator=q.integer*10n**BigInt(v.scale);
 const cents=numerator/denominator+(2n*(numerator%denominator)>=denominator?1n:0n);
 if(cents>maxCents)return null;
 return String(cents/100n)+"."+String(cents%100n).padStart(2,"0");
}

function recognize(question:string){
 // Match the Czech spelling explicitly, preserving the raw ticker token.
 // Never remove accents or apply compatibility normalization to identifiers.
 const q=question.replace(/ +/g," ");
 const m=/^(?:evidovan[áa] )?hodnota pozice(?: ([A-Z0-9][A-Z0-9._-]{0,31}))? (?:přepočten[áa] |prepocten[áa] |přepočítan[áa] |prepocitan[áa] )?na (?:jeden kus|jednu akcii|jeden pod[íi]l|jednu jednotku)[?.]?$/iu.exec(q)??/^jak[áa] (?:evidovan[áa] )?hodnota pozice(?: ([A-Z0-9][A-Z0-9._-]{0,31}))? p[rř]ipad[áa] na (?:jeden kus|jednu akcii|jeden pod[íi]l|jednu jednotku)[?.]?$/iu.exec(q)??/^kolik (?:K[čc]|korun) z (?:evidovan[ée] )?hodnoty pozice(?: ([A-Z0-9][A-Z0-9._-]{0,31}))? p[rř]ipad[áa] na (?:jeden kus|jednu akcii|jeden pod[íi]l|jednu jednotku)[?.]?$/iu.exec(q);
 if(!m||(m[1]&&!/^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$/.test(m[1])))return null;
 return {mentioned:m[1]?.toUpperCase()??null};
}

/** Experimental read-only preview. Explicit confirmed symbol is mandatory.
 * Existing structured answer projection owns validation of supplied evidence.
 * Do not interpret this as a quote, cost basis, trade or financial advice. */
export function buildPositionUnitValuePreview(question:unknown,referenceDate:string,rawReport:unknown,confirmedTicker:unknown=null){
 if(!validLocalQuestion(question))throw Error("Invalid position unit value question");
 inspectQuestionPeriod(question,referenceDate);
 const base={schema:"financeos-position-unit-value-v1" as const,question,
   caveats:[...caveats],rounding:"half-away-from-zero-to-haler" as const,
   sourceAuthenticityVerified:false as const,completeCoverageVerified:false as const,
   semanticVerified:false as const,executionAuthorized:false as const,
   requiresUserConfirmation:true as const,modelUsed:false as const,financialDataFetched:false as const};
 const recognized=recognize(question);
 if(!recognized)return {...base,status:"clarify" as const,reason:"unsupported-request" as const,metric:null,ticker:null,value:null};
 const ticker=parsePositionSymbol(confirmedTicker);
 if(!ticker)return {...base,status:"blocked" as const,reason:"ticker-unconfirmed" as const,metric,ticker:null,value:null};
 const identity=inspectPositionQuestionIdentity(question,ticker);
 if(identity.status!=="consistent"||(recognized.mentioned!==null&&recognized.mentioned!==ticker))
   return {...base,status:"blocked" as const,reason:"ticker-conflict" as const,metric,ticker:null,value:null};
 const source=buildStructuredAnswerPreview("Hodnota pozice a počet kusů?",referenceDate,route,rawReport,ticker);
 const v=source.rows.find(r=>r.id==="position-value"),q=source.rows.find(r=>r.id==="position-quantity");
 if(source.status!=="values-review"||source.returnedValueCount!==2||source.rows.length!==2||
    !v||!q||v.unit!=="CZK"||q.unit!=="quantity"||v.findingId!=="position-overview"||q.findingId!==v.findingId||
    v.state!=="recorded-value"||q.state!=="recorded-value"||v.findingStatus!=="observed"||q.findingStatus!=="observed"||
    v.value===null||q.value===null)
   return {...base,status:"blocked" as const,reason:"source-not-verified-for-calculation" as const,metric,ticker,value:null};
 const value=divideValue(v.value,q.value);
 if(value===null)return {...base,status:"blocked" as const,reason:"invalid-or-out-of-range-operands" as const,metric,ticker,value:null};
 return {...base,status:"value-review" as const,reason:null,metric,ticker,value};
}

/** Pure route metadata; the mentioned ticker is never a confirmation. */
export function recognizePositionUnitOperation(question:string){
 const match=recognize(question);
 return match?{id:metric.id,mentionedTicker:match.mentioned}:null;
}
