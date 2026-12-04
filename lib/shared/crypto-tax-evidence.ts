import {buildFifoEvidence,type LotEvent} from "./fifo-evidence.ts";
import {recordedReportDay} from "./recorded-report-day.ts";
type CryptoEvent=LotEvent&{provider:string;currency:string;category:string|null;flowScope:string|null;nativeAmount:number|null;raw:unknown};
export type {CryptoEvent};
const fiat=new Set(["CZK","EUR","USD","GBP","JPY","CHF","CAD","AUD"]);
function rawObject(raw:unknown):Record<string,unknown>{
 if(typeof raw!=="string"||raw.length>1000000)return {};
 try{const parsed=JSON.parse(raw);return parsed&&typeof parsed==="object"&&!Array.isArray(parsed)?parsed:{};}catch{return {};}
}
function number(raw:unknown){return typeof raw==="number"?raw:typeof raw==="string"&&raw.trim()!==""?Number(raw):NaN;}
/** Strict allowlist of explicit pair spellings. No fallback from guessed quote currency.
 * Unsupported/ambiguous trade may also affect a quote-side asset: veto the account. */
export function isSupportedFiatTrade(e:CryptoEvent){
 if(recordedReportDay(e.occurredAt)===null||e.provider!=="kraken"||!e.assetId||!e.symbol||!fiat.has(e.currency)||!["buy","sell"].includes(e.kind))return false;
 const raw=rawObject(e.raw);
 if(raw.type!==e.kind||typeof raw.pair!=="string"||e.quantity===null||!Number.isFinite(e.quantity)||e.quantity<=0||e.nativeAmount===null)return false;
 const bases=e.symbol==="BTC"?["BTC","XBT","XXBT"]:e.symbol==="ETH"?["ETH","XETH"]:[e.symbol];
 const quotes=[e.currency,"Z"+e.currency];
 if(!bases.some(b=>quotes.some(q=>raw.pair===b+q||raw.pair===b+"/"+q)))return false;
 const vol=number(raw.vol),cost=number(raw.cost),time=number(raw.time);
 // Restrict to explicit fiat spot trades, with no leverage/margin metadata.
 if(!Number.isFinite(vol)||vol!==e.quantity||!Number.isFinite(cost)||cost<=0||cost!==Math.abs(e.nativeAmount)||
    (e.kind==="buy"?e.nativeAmount>=0:e.nativeAmount<=0)||!Number.isFinite(time)||time<=0||Math.abs(time*1000-Date.parse(e.occurredAt))>=1)return false;
 if(number(raw.margin)!==0||raw.leverage!==undefined&&raw.leverage!=="none"&&raw.leverage!=="1:1")return false;
 return true;
}
export function buildCryptoEvidence(events:readonly CryptoEvent[],year:number,asOf:string,full=false){
 const scoped=events.filter(e=>{const day=recordedReportDay(e.occurredAt);return day===null||day<=asOf;});
 const inYear=(e:CryptoEvent)=>recordedReportDay(e.occurredAt)?.slice(0,4)===String(year);
 const blockers=new Map<string,CryptoEvent>();
 let unsupportedTradeCount=0;
 for(const e of scoped){if(e.category==="kraken_trade_pair_review"||((e.kind==="buy"||e.kind==="sell")&&!isSupportedFiatTrade(e))){blockers.set(e.accountId,e);if(inYear(e))unsupportedTradeCount++;}}
 const fifoEvents:LotEvent[]=scoped.map(e=>({...e}));
 // Do not suppress unsupported sale rows; account-level sentinel blocks every asset
 // when the missing quote-side leg might have affected other inventory.
 for(const e of blockers.values()){
   // Preserve the original identity for deduplicating undated diagnostics.
   fifoEvents.push({...e,assetId:null,kind:"adjustment"});
 }
 const fifo=buildFifoEvidence(fifoEvents,year,asOf,"crypto",full);
 const rows=scoped.filter(inYear);
 const transfers=rows.filter(e=>["transfer","deposit","withdrawal"].includes(e.kind));
 const other=rows.filter(e=>!["buy","sell","transfer","deposit","withdrawal"].includes(e.kind));
 const ordered=[...transfers,...other].sort((a,b)=>b.occurredAt.localeCompare(a.occurredAt)||a.id.localeCompare(b.id));
 const details=(full?ordered:ordered.slice(0,100)).map(e=>({
 id:e.id,accountName:e.accountName,symbol:e.symbol,date:e.occurredAt.slice(0,10),kind:e.kind,category:e.category,flowScope:e.flowScope,quantity:e.quantity
 }));
 return {...fifo,transferCount:transfers.length,otherCount:other.length,unsupportedTradeCount,
   blockedAccountCount:blockers.size,movementDetails:details,movementTruncated:!full&&transfers.length+other.length>100};
}
