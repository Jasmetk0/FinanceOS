import {normalizeKrakenAssetCode} from "./kraken-pair-resolution.ts";
type Obj=Record<string,unknown>;
export type TradeLeg={id:string;ref:string|null;asset:string|null;amount:number|null;fee:number|null;date:string|null};
export type TradeSource={id:string;date:string;kind:string;baseRaw:string|null;quote:string;quantity:number|null;amount:number|null;raw:unknown};
function obj(raw:unknown):Obj{
 if(typeof raw==="string"){try{const v=JSON.parse(raw);return v&&typeof v==="object"&&!Array.isArray(v)?v:{};}catch{return {};}}
 return raw&&typeof raw==="object"&&!Array.isArray(raw)?raw as Obj:{};
}
function numeric(v:unknown){const n=typeof v==="number"?v:typeof v==="string"&&v.trim()!==""?Number(v):NaN;return Number.isFinite(n)?n:null;}
function code(v:unknown){return typeof v==="string"&&/^[A-Z0-9][A-Z0-9.]{0,31}$/.test(v)?v:null;}
export function readTradeLeg(id:string,raw:unknown):TradeLeg{
 const v=obj(raw),time=numeric(v.time),stamp=time!==null&&time>0?new Date(time*1000):null;
 const fee=numeric(v.fee);
 return {id,ref:typeof v.refid==="string"&&v.refid.trim()&&v.refid.length<=200?v.refid:null,asset:code(v.asset),amount:numeric(v.amount),fee:fee!==null&&fee>=0?fee:null,date:stamp&&Number.isFinite(stamp.getTime())?stamp.toISOString().slice(0,10):null};
}
export function reconcileTradeLegs(trade:TradeSource,legs:readonly TradeLeg[]){
 const raw=obj(trade.raw),volume=numeric(raw.vol),cost=numeric(raw.cost),buy=trade.kind==="buy";
 let status:"matched"|"missing"|"conflict"|"unsupported"="unsupported";
 const clean=legs.map(l=>({...l,net:l.amount!==null&&l.fee!==null&&Number.isFinite(l.amount-l.fee)?l.amount-l.fee:null}));
 if((buy||trade.kind==="sell")&&trade.baseRaw&&raw.type===trade.kind&&numeric(raw.margin)===0&&
   (raw.leverage===undefined||raw.leverage==="none"||raw.leverage==="1:1")&&
   volume!==null&&volume>0&&cost!==null&&cost>0&&trade.quantity===volume&&trade.amount===(buy?-cost:cost)){
   status=legs.length<2?"missing":"conflict";
   if(legs.length===2&&new Set(legs.map(l=>l.id)).size===2&&legs.every(l=>l.ref===trade.id&&l.date===trade.date&&l.fee!==null&&l.asset!==null)){
     const base=legs.find(l=>l.asset===trade.baseRaw);
     const quote=legs.find(l=>l!==base&&l.asset!==null&&normalizeKrakenAssetCode(l.asset)===trade.quote);
     if(base&&quote&&base.amount===(buy?volume:-volume)&&quote.amount===(buy?-cost:cost)&&clean.every(l=>l.net!==null))status="matched";
   }
 }
 return {id:trade.id,date:trade.date,kind:trade.kind,baseRaw:trade.baseRaw,quote:trade.quote,status,legs:clean};
}
