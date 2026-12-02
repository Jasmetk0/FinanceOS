type HistoryRow={id:string;currency:string;source:string;warning:string|null;points:{date:string;close:number}[]};
type RateLookup=(date:string)=>Promise<Record<string,number>>;
function validDate(date:string){
 const t=Date.parse(date+"T00:00:00Z");
 return /^\d{4}-\d{2}-\d{2}$/.test(date)&&Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===date;
}
/** Convert complete historical index series, never substitute a current rate,
 * interpolate or silently drop a date with missing FX. All selected rows
 * survive as explicit success/failure rows. The caller supplies historical
 * rates and controls network access. No account data is needed. */
export async function historicalRowsToCzk<T extends HistoryRow>(rows:readonly T[],asOf:string,lookup:RateLookup,enabled=true):Promise<T[]>{
 if(!validDate(asOf)||rows.length<1||rows.length>4||new Set(rows.map(r=>r.id)).size!==rows.length)
   throw new RangeError("Neplatný výběr indexů nebo datum přepočtu.");
 const rateCache=new Map<string,Promise<Record<string,number>>>();
 function rate(date:string){
   let p=rateCache.get(date);
   if(!p){p=Promise.resolve().then(()=>lookup(date));rateCache.set(date,p);}
   return p;
 }
 return Promise.all(rows.map(async row=>{
   const original=row.currency;
   const source=row.source+" · "+original+" → CZK · historický fixing ČNB";
   const warning=(message:string)=>[row.warning,message].filter(Boolean).join(" ");
   try{
     if(!enabled)throw new Error("Externí měnové dotazy jsou vypnuté.");
     if(!/^[A-Z]{3}$/.test(original)||row.points.length>4000)throw new Error("Neplatná měna nebo rozsah historie.");
     let previous="";
     const input=row.points.filter(p=>{
       if(!validDate(p.date)||p.date<=previous||!Number.isFinite(p.close)||p.close<=0)
         throw new Error("Neplatný nebo duplicitní historický kurz indexu.");
       previous=p.date;
       return p.date<asOf;
     });
     if(!input.length)throw new Error("Chybí dokončené historické kurzy indexu.");
     const points=await Promise.all(input.map(async p=>{
       const fx=original==="CZK"?1:(await rate(p.date))[original];
       if(!Number.isFinite(fx)||fx<=0)throw new Error("Chybí platný kurz "+original+" k "+p.date+".");
       const close=p.close*fx;
       if(!Number.isFinite(close)||close<=0)throw new Error("Neplatný přepočet k "+p.date+".");
       return {date:p.date,close};
     }));
     return {...row,currency:"CZK",source,points};
   }catch(e){
     return {...row,currency:"CZK",source,points:[],warning:warning("Korunová řada nedostupná: "+(e instanceof Error?e.message:String(e)))};
   }
 }));
}
