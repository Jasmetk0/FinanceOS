export type RebalanceInput={assetClass:string;currentValueCzk:number;targetPct:number};
const MAX_VALUE=1e12;
const sum=(values:number[])=>values.reduce((a,b)=>a+b,0);
/** Fixed-price, frictionless allocation arithmetic. Contributions only
 * distributes money proportionally to deficits at the final total, never
 * sells. Full rebalance targets the same total including new contributions.
 * No tax lots, liquidity, individual instruments or transaction execution. */
export function simulateRebalance(rows:readonly RebalanceInput[],monthlyCzk:number,months:number,extraCzk:number){
 if(rows.length<1||rows.length>50||new Set(rows.map(r=>r.assetClass)).size!==rows.length||
    rows.some(r=>!r.assetClass||!Number.isFinite(r.currentValueCzk)||r.currentValueCzk<0||r.currentValueCzk>MAX_VALUE||
      !Number.isFinite(r.targetPct)||r.targetPct<0||r.targetPct>100))
   throw new RangeError("Simulace vyžaduje platné nezáporné hodnoty jednotlivých tříd aktiv.");
 if(!Number.isFinite(monthlyCzk)||monthlyCzk<0||monthlyCzk>1e8||!Number.isInteger(months)||months<0||months>120||
    !Number.isFinite(extraCzk)||extraCzk<0||extraCzk>1e9)throw new RangeError("Neplatný příspěvek nebo horizont (0–120 měsíců).");
 const targetSum=sum(rows.map(r=>r.targetPct));
 if(Math.abs(targetSum-100)>0.05+1e-10)throw new RangeError("Nejdřív ulož cílové váhy se součtem 100 %.");
 const weights=rows.map(r=>r.targetPct/targetSum);
 const initial=sum(rows.map(r=>r.currentValueCzk)),contribution=monthlyCzk*months+extraCzk,finalTotal=initial+contribution;
 const targets=weights.map(w=>w*finalTotal);
 const gaps=rows.map((r,i)=>Math.max(0,targets[i]-r.currentValueCzk));
 const totalGap=sum(gaps);
 if(contribution>0&&totalGap<=0)throw new RangeError("Příspěvek nelze rozdělit.");
 const buys=gaps.map(g=>totalGap>0?g/totalGap*contribution:0);
 // Analytical minimum: all current values must fit under final target weights.
 // An existing positive position with target zero cannot be diluted to exactly zero.
 let minimumCapital:number|null=initial;
 for(let i=0;i<rows.length;i++){
   const current=rows[i].currentValueCzk;
   if(weights[i]===0){if(current>0){minimumCapital=null;break;}}
   else minimumCapital=Math.max(minimumCapital,current/weights[i]);
 }
 const minimumAdditionalCzk=minimumCapital!==null&&Number.isFinite(minimumCapital)?Math.max(0,minimumCapital-initial):null;
 const remaining=minimumAdditionalCzk===null?null:Math.max(0,minimumAdditionalCzk-extraCzk);
 const rawMonths=remaining===null?null:remaining===0?0:monthlyCzk>0?Math.ceil(remaining/monthlyCzk-1e-10):null;
 const minimumMonths=rawMonths!==null&&Number.isSafeInteger(rawMonths)?Math.max(0,rawMonths):null;
 const pct=(v:number,total:number)=>total>0?100*v/total:null;
 const result=rows.map((r,i)=>{
   const targetPct=weights[i]*100,contributionsOnlyCzk=r.currentValueCzk+buys[i],fullDeltaCzk=targets[i]-r.currentValueCzk;
   const afterPct=pct(contributionsOnlyCzk,finalTotal);
   return {...r,targetPct,currentPct:pct(r.currentValueCzk,initial),contributionCzk:buys[i],contributionsOnlyCzk,afterPct,
     driftPct:afterPct===null?null:afterPct-targetPct,fullTargetCzk:targets[i],fullDeltaCzk};
 });
 const fullBuyCzk=sum(result.map(r=>Math.max(0,r.fullDeltaCzk))),fullSellCzk=sum(result.map(r=>Math.max(0,-r.fullDeltaCzk)));
 const maxDriftPct=finalTotal>0?Math.max(...result.map(r=>Math.abs(r.driftPct??0))):null;
 const tolerance=Math.max(1e-6,finalTotal*1e-10);
 if(Math.abs(sum(buys)-contribution)>tolerance||Math.abs(fullBuyCzk-fullSellCzk-contribution)>tolerance||
    Math.abs(sum(result.map(r=>r.contributionsOnlyCzk))-finalTotal)>tolerance)
   throw new RangeError("Simulace nezachovala hodnotu.");
 return {rows:result,initialCzk:initial,contributionCzk:contribution,finalCzk:finalTotal,minimumAdditionalCzk,minimumMonths,maxDriftPct,fullBuyCzk,fullSellCzk,normalized:Math.abs(targetSum-100)>1e-9,targetSum};
}
