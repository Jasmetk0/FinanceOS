/** Fictional, internally reconciled CZK portfolio. No database or network access. */
export function buildPreviewDemo(asOf=new Date().toISOString().slice(0,10)){
 const date=new Date(asOf+"T00:00:00.000Z");
 if(!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==asOf)throw Error("Invalid demo date.");
 const stamp=asOf+"T00:00:00.000Z",provider="trading212",accountId="demo-fictional-broker";
 const raw=JSON.stringify({synthetic:true});
 const instruments=[
  {id:"demo-fictional-index",symbol:"DEMO-WORLD",name:"Fiktivní světový fond",asset_class:"etf",units:5,cost:0,price:0,quantity:0},
  {id:"demo-fictional-stock",symbol:"DEMO-TECH",name:"Fiktivní technologická akcie",asset_class:"stock",units:3,cost:0,price:0,quantity:0},
 ];
 const assets=instruments.map(({id,symbol,name,asset_class})=>({id,provider,external_id:id,symbol,name,asset_class,currency:"CZK",listing_symbol:symbol,raw_json:raw}));
 const transactions=[],snapshots=[],assetPrices=[];
 let cash=0;
 const tx=(id,kind,occurred_at,amount,extra={})=>({id,provider,account_id:accountId,external_id:id,kind,occurred_at,currency:"CZK",amount,amount_czk:amount,fee:0,note:"Fiktivní data Preview",flow_scope:kind==="deposit"?"external":"not_applicable",raw_json:raw,...extra});
 for(let i=0;i<12;i++){
   const day=i===11?asOf:new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth()-11+i,1)).toISOString().slice(0,10);
   const occurred=day+"T00:00:00.000Z";
   cash+=10000;
   transactions.push(tx("demo-deposit-"+i,"deposit",occurred,10000,{category:"cash_in_external"}));
   for(const [j,item] of instruments.entries()){
     const price=j===0?1000+25*i+(i%3===0?0:-35):800+18*i+(i%4===0?-60:20);
     const cost=item.units*price;
     item.price=price;item.cost+=cost;item.quantity+=item.units;cash-=cost;
     transactions.push(tx(item.id+"-buy-"+i,"buy",occurred,-cost,{asset_id:item.id,quantity:item.units,price}));
     assetPrices.push({asset_id:item.id,price_date:day,close:price,currency:"CZK",close_czk:price,source:"synthetic-demo",imported_at:stamp});
   }
   const invested=instruments.reduce((sum,item)=>sum+item.price*item.quantity,0);
   snapshots.push({account_id:accountId,recorded_at:occurred,total_value_czk:cash+invested,cash_value_czk:cash,invested_value_czk:invested,source:"reconstructed",quality:"partial",raw_json:raw});
 }
 const holdings=instruments.map(item=>{
   const market=item.price*item.quantity,pnl=market-item.cost;
   return {id:item.id+"-holding",account_id:accountId,asset_id:item.id,quantity:item.quantity,average_price:item.cost/item.quantity,current_price:item.price,currency:"CZK",market_value:market,market_value_czk:market,unrealized_pnl:pnl,unrealized_pnl_czk:pnl,updated_at:stamp,raw_json:raw};
 });
 const invested=holdings.reduce((sum,h)=>sum+h.market_value_czk,0),pnl=holdings.reduce((sum,h)=>sum+h.unrealized_pnl_czk,0);
 const accounts=[{id:accountId,provider,external_id:accountId,name:"DEMO – fiktivní investiční účet",type:"brokerage",currency:"CZK",cash_value:cash,invested_value:invested,total_value:cash+invested,realized_pnl:0,unrealized_pnl:pnl,realized_pnl_status:"available",unrealized_pnl_status:"available",cash_value_czk:cash,invested_value_czk:invested,total_value_czk:cash+invested,realized_pnl_czk:0,unrealized_pnl_czk:pnl,reconciliation_status:"ok",updated_at:stamp,raw_json:raw}];
 return {version:2,schemaVersion:2,generatedAt:stamp,synthetic:true,demoProfile:"financeos-preview-demo-v1",accounts,assets,holdings,transactions,snapshots,assetPrices,connections:[],providerSyncState:[],krakenTradeLedger:[],planTargets:[],planSettings:[],investmentJournal:[],dataHealth:{historicalPriceRows:assetPrices.length,counts:{accounts:1,assets:2,holdings:2,transactions:transactions.length,snapshots:snapshots.length,providerSyncState:0,krakenTradeLedger:0}}};
}
