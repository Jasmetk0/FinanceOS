/** Partial recorded-trade estimate, not account NAV. The caller has already
 * excluded instruments whose unit history is uncertain. Count only known
 * nonzero balances; an absent price is not a zero-valued position. */
export function buildPricedHistorySeries(
 dates:readonly string[],
 events:ReadonlyMap<string,readonly {date:string;delta:number;resetPrice?:boolean}[]>,
 prices:ReadonlyMap<string,ReadonlyMap<string,number>>
){
 const state=[...events].map(([id,rows])=>({id,rows,index:0,quantity:0,lastPrice:null as number|null}));
 return dates.map(date=>{
   let total=0,pricedAssets=0,exactPricedAssets=0,carriedPricedAssets=0,unpricedAssets=0;
   for(const asset of state){
     while(asset.index<asset.rows.length&&asset.rows[asset.index].date<=date){
       const event=asset.rows[asset.index++];
       if(event.resetPrice)asset.lastPrice=null;
       asset.quantity+=event.delta;
     }
     const exact=prices.get(asset.id)?.get(date);
     const validExact=exact!==undefined&&Number.isFinite(exact)&&exact>0;
     if(validExact)asset.lastPrice=exact;
     if(!Number.isFinite(asset.quantity)){unpricedAssets++;continue;}
     if(Math.abs(asset.quantity)<=1e-12)continue;
     const price=asset.lastPrice;
     const value=price===null?NaN:asset.quantity*price;
     if(!Number.isFinite(value)||!Number.isFinite(total+value)){unpricedAssets++;continue;}
     total+=value;pricedAssets++;
     if(validExact)exactPricedAssets++;else carriedPricedAssets++;
   }
   return {date,valueCzk:pricedAssets>0?total:null,pricedAssets,exactPricedAssets,carriedPricedAssets,unpricedAssets};
 });
}
