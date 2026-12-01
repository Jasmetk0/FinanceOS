type Obj=Record<string,unknown>;
function object(v:unknown):Obj{return v!==null&&typeof v==="object"&&!Array.isArray(v)?v as Obj:{};}
const lamports=(v:unknown):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=0;
export function confirmedSolanaTransaction(transaction:unknown){
 const meta=object(object(transaction).meta);
 return Object.hasOwn(meta,"err")&&meta.err===null;
}
export function solanaLamportDelta(pre:unknown,post:unknown):number|null{
 return lamports(pre)&&lamports(post)?post-pre:null;
}
export function readSolanaWalletBalances(native:unknown,legacy:unknown,token2022:unknown,address:string){
 const balance=object(native).value;
 if(!lamports(balance))throw Error("Invalid Solana native balance");
 const tokens=new Map<string,number>(),seen=new Set<string>();
 for(const response of [legacy,token2022]){
   const rows=object(response).value;
   if(!Array.isArray(rows))throw Error("Invalid Solana token account response");
   for(const raw of rows){
     const entry=object(raw),info=object(object(object(object(entry.account).data).parsed).info);
     const id=entry.pubkey,mint=info.mint,amount=object(info.tokenAmount).uiAmountString;
     if(typeof id!=="string"||!id||seen.has(id)||typeof mint!=="string"||!mint||
       info.owner!==address||typeof amount!=="string"||!/^\d+(?:\.\d+)?$/.test(amount)||!Number.isFinite(Number(amount)))
       throw Error("Invalid or duplicate Solana token account");
     seen.add(id);
     const quantity=(tokens.get(mint)??0)+Number(amount);
     if(!Number.isFinite(quantity))throw Error("Invalid Solana token total");
     tokens.set(mint,quantity);
   }
 }
 return {sol:balance/1e9,tokens:[...tokens].filter(([,quantity])=>quantity>0).map(([mint,quantity])=>({mint,quantity}))};
}
