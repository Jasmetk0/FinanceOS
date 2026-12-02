type Obj=Record<string,unknown>;
function object(v:unknown):Obj{return v&&typeof v==="object"&&!Array.isArray(v)?v as Obj:{};}
function rawObject(raw:unknown):Obj{
 if(typeof raw!=="string"||raw.length>1000000)return {};
 try{return object(JSON.parse(raw));}catch{return {};}
}
const signature=(v:unknown):string|null=>typeof v==="string"&&/^[1-9A-HJ-NP-Za-km-z]{64,100}$/.test(v)?v:null;
export function fundingSignature(raw:unknown):string|null{
 const data=rawObject(raw);
 const direct=signature(data.financeOsFundingTxid);
 const status=signature(object(data.financeOsWithdrawalStatus).txid);
 const deposit=signature(object(data.financeOsDepositStatus).txid);
 const ids=[...new Set([direct,status,deposit].filter((x):x is string=>x!==null))];
 return ids.length===1?ids[0]:null;
}
export function matchesWalletAddress(candidate:string,address:string){
 return address!==""&&candidate.trim()===address;
}
export type ChainTransfer={id:string;occurredAt:string;currency:string;amount:number;direction:"to_phantom"|"from_phantom";rawJson:string};
export type WalletDelta={signature:string;occurredAt:string;symbol:string;quantity:number};
export function verifiedTransferMatches(sources:readonly ChainTransfer[],candidates:readonly WalletDelta[],reserved:ReadonlySet<string>=new Set()){
 const sourceCounts=new Map<string,number>(),bySignature=new Map<string,WalletDelta[]>();
 for(const c of candidates){const list=bySignature.get(c.signature)??[];list.push(c);bySignature.set(c.signature,list);}
 for(const s of sources){const sig=fundingSignature(s.rawJson);if(sig)sourceCounts.set(sig,(sourceCounts.get(sig)??0)+1);}
 const result=new Map<string,WalletDelta>();
 for(const s of sources){
   const sig=fundingSignature(s.rawJson);
   if(!sig||sourceCounts.get(sig)!==1||reserved.has(sig)||!Number.isFinite(s.amount)||s.amount<=0)continue;
   const sourceTime=Date.parse(s.occurredAt);
   if(!Number.isFinite(sourceTime))continue;
   const possible=(bySignature.get(sig)??[]).filter(c=>c.symbol===s.currency&&Number.isFinite(c.quantity)&&
    (s.direction==="to_phantom"?c.quantity>0:c.quantity<0)&&
    Math.abs(s.amount-Math.abs(c.quantity))<=Math.max(1e-8,s.amount*1e-6)&&
    Math.abs(Date.parse(c.occurredAt)-sourceTime)<=86400000);
   if(possible.length===1)result.set(s.id,possible[0]);
 }
 return result;
}
// Incoming mirrored ledger amounts are not independent acquisition evidence.
export function candidateOutgoingBookValue(direction:"in"|"out",value:unknown,historyComplete:boolean):number|null{
 return direction==="out"&&historyComplete&&typeof value==="number"&&Number.isFinite(value)&&value<0?Math.abs(value):null;
}
