export const STRESS_CLASSES=["etf","stock","crypto","p2p","cash","other"] as const;
export type StressClass=typeof STRESS_CLASSES[number];
export type StressShocks=Record<StressClass,number>;
export type StressHolding={assetClass:string;currentValueCzk:number};
export const STRESS_PRESETS=[
 {id:"neutral",label:"Bez šoku",shocks:{etf:0,stock:0,crypto:0,p2p:0,cash:0,other:0}},
 {id:"equity",label:"Akciový propad",shocks:{etf:-30,stock:-40,crypto:-45,p2p:-5,cash:0,other:-10}},
 {id:"crypto",label:"Krypto propad",shocks:{etf:-5,stock:-10,crypto:-75,p2p:0,cash:0,other:0}},
 {id:"broad",label:"Hluboký plošný propad",shocks:{etf:-50,stock:-60,crypto:-80,p2p:-20,cash:0,other:-30}},
 {id:"recovery",label:"Růstový scénář",shocks:{etf:20,stock:30,crypto:50,p2p:0,cash:0,other:5}},
] satisfies {id:string;label:string;shocks:StressShocks}[];
/** Deterministic simultaneous CZK value shocks, not a probability model.
 * One shock per mutually exclusive plan class. No separate FX or ETF
 * look-through overlay, which could count the same value twice. */
export function stressPortfolio(holdings:readonly StressHolding[],shocks:StressShocks){
 const ids=new Set(holdings.map(r=>r.assetClass));
 if(holdings.length!==STRESS_CLASSES.length||ids.size!==STRESS_CLASSES.length||
    STRESS_CLASSES.some(k=>!ids.has(k))||
    holdings.some(r=>!Number.isFinite(r.currentValueCzk)||r.currentValueCzk<0||r.currentValueCzk>1e12))
   throw new RangeError("Zátěžový test vyžaduje všech šest nezáporných tříd aktiv investičního plánu.");
 if(Object.keys(shocks).length!==STRESS_CLASSES.length||
    STRESS_CLASSES.some(k=>!Object.hasOwn(shocks,k)||!Number.isFinite(shocks[k])||shocks[k]<-100||shocks[k]>1000))
   throw new RangeError("Každý šok musí být v rozsahu −100 až +1000 %.");
 const initialCzk=holdings.reduce((s,r)=>s+r.currentValueCzk,0);
 const parts=holdings.map(r=>{
   const shockPct=shocks[r.assetClass as StressClass],afterCzk=r.currentValueCzk*(1+shockPct/100);
   return {...r,shockPct,afterCzk,changeCzk:afterCzk-r.currentValueCzk};
 });
 const afterCzk=parts.reduce((s,r)=>s+r.afterCzk,0),changeCzk=afterCzk-initialCzk;
 const grossLossCzk=parts.reduce((s,r)=>s+Math.max(0,-r.changeCzk),0);
 const grossGainCzk=parts.reduce((s,r)=>s+Math.max(0,r.changeCzk),0);
 const pct=(n:number,d:number)=>d>0?100*n/d:null;
 const changePct=pct(changeCzk,initialCzk);
 // Recovery is the gain from the reduced base back to the original value.
 const recoveryPct=initialCzk<=0?null:afterCzk>=initialCzk?0:afterCzk===0?null:pct(initialCzk-afterCzk,afterCzk);
 const rows=parts.map(r=>({...r,beforePct:pct(r.currentValueCzk,initialCzk),afterPct:pct(r.afterCzk,afterCzk),
   contributionPp:pct(r.changeCzk,initialCzk)}));
 if(![initialCzk,afterCzk,changeCzk,grossLossCzk,grossGainCzk].every(Number.isFinite)||
    Math.abs(grossGainCzk-grossLossCzk-changeCzk)>Math.max(1e-6,initialCzk*1e-10,afterCzk*1e-10))
   throw new RangeError("Nesouhlasí součet zátěžového testu.");
 return {initialCzk,afterCzk,changeCzk,changePct,grossLossCzk,grossGainCzk,recoveryPct,rows};
}
