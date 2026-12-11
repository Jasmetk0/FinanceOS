"use strict";
// Test-only preload; application code never imports this file.
// eslint-disable-next-line @typescript-eslint/no-require-imports -- Node CommonJS benchmark preload
const fs=require("node:fs"),path=require("node:path");
function fixtureResponse(url,method,auth,phase,asOf){
 if(phase==="csv-malformed"&&url.href==="https://synthetic-export.invalid/report.csv"&&method==="GET"&&auth===null){
  return new Response(["Action,Time (UTC),ID,Total (CZK)",
    "Deposit,"+asOf+" 12:00:00,preflight-must-not-insert,900",
    "Withdrawal,"+asOf+" 12:01:00,malformed-cash,"
  ].join("\n"),{headers:{"content-type":"text/csv"}});
 }
 if(phase==="csv-reconciliation"&&url.href==="https://synthetic-export.invalid/report.csv"&&method==="GET"&&auth===null){
  return new Response(["Action,Time (UTC),ID,Total (CZK)",
    "Deposit,"+asOf+" 10:00:00,dep1,3000",
    "Withdrawal,"+asOf+" 10:03:00,w1,500",
    "Deposit,"+asOf+" 10:00:00,distinct-same-amount,3000",
    "Deposit,"+asOf+" 11:00:00,csv-only,700",
    "Deposit,"+asOf+" 10:00:00,dep1,3000"
  ].join("\n"),{headers:{"content-type":"text/csv"}});
 }
 if(url.origin!=="https://demo.trading212.com"||auth!=="Basic "+Buffer.from("synthetic-key:synthetic-secret").toString("base64"))throw Error("Unexpected fixture request");
 const p=url.pathname.replace(/^\/api\/v0/,"");
 const stamp=i=>asOf+"T10:"+String(i).padStart(2,"0")+":00Z";
 const instrument={ticker:"SYNTH_US_EQ",name:"Synthetic stock",shortName:"SYNTH",currencyCode:"CZK",currency:"CZK",type:"STOCK"};
 const cash=(id,type,amount,i)=>({id,type,amount,currency:"CZK",dateTime:stamp(i)});
 if(method==="GET"){
  if(p==="/equity/account/summary"){
   if(phase==="snapshot-summary-incomplete")return {id:"fixture-account",currency:"CZK",cash:{},investments:{}};
   const changed=phase==="snapshot-fx-failure"||phase==="snapshot-write-failure";
   return {id:"fixture-account",currency:"CZK",totalValue:changed?3500:2500,cash:{availableToTrade:1500,inPies:0,reservedForOrders:0},investments:{currentValue:changed?2000:1000,realizedProfitLoss:0,unrealizedProfitLoss:0}};
  }
  if(p==="/equity/positions"){
   if(phase==="snapshot-summary-incomplete")return [];
   const rows=[{instrument,quantity:10,currentPrice:100,averagePricePaid:100,walletImpact:{currency:"CZK",currentValue:1000,unrealizedProfitLoss:0}}];
   if(phase==="snapshot-fx-failure"||phase==="snapshot-write-failure")rows.push({
    instrument:{...instrument,ticker:"SECOND_US_EQ",shortName:"SECOND"},quantity:10,currentPrice:100,averagePricePaid:100,
    walletImpact:{currency:phase==="snapshot-fx-failure"?"ZZZ":"CZK",currentValue:1000,unrealizedProfitLoss:0}
   });
   return rows;
  }
  if(p==="/equity/metadata/instruments")return [instrument];
  if(["/equity/orders","/equity/metadata/exchanges","/equity/pies"].includes(p))return [];
  if(p==="/equity/history/orders")return {items:[{order:{id:"o1",instrument,side:"BUY",status:"FILLED",currency:"CZK",filledValue:1000},fill:{id:"f1",type:"TRADE",quantity:10,price:100,filledAt:stamp(1),walletImpact:{currency:"CZK",netValue:-1000}}}],nextPagePath:null};
  if(p==="/equity/history/dividends")return {items:[{id:"d1",reference:"d1",ticker:instrument.ticker,type:"ORDINARY",amount:50,currency:"CZK",paidOn:stamp(2)}],nextPagePath:null};
  if(p==="/equity/history/transactions"){
   if(url.searchParams.get("cursor")==="older"){
    const withdraw=cash("w1","WITHDRAW",-500,3);
    if(phase==="malformed")delete withdraw.amount;
    return {items:[withdraw,cash("t1","TRANSFER",-100,4),cash("t2","TRANSFER",100,5)],nextPagePath:null};
   }
   if(url.searchParams.has("cursor"))throw Error("Unexpected cursor");
   return {items:[cash("dep1","DEPOSIT",3000,0)],nextPagePath:"/api/v0/equity/history/transactions?cursor=older"};
  }
 }
 if(p==="/equity/history/exports"&&["csv-reconciliation","csv-malformed"].includes(phase)&&method==="GET")return [{reportId:847,status:"Finished",downloadLink:"https://synthetic-export.invalid/report.csv"}];
 if(p==="/equity/history/exports")return new Response("Fixture: report endpoint unavailable",{status:403});
 throw Error("Unexpected fixture endpoint: "+method+" "+p);
}
module.exports={fixtureResponse};
if(process.env.FINANCEOS_DATA_DIR?.includes("financeos-bench-t212-")){
 const original=globalThis.fetch;
 globalThis.fetch=async (input,init)=>{
   const url=new URL(typeof input==="string"||input instanceof URL?String(input):input.url);
   if(url.origin.startsWith("http://127.0.0.1:"))return original(input,init);
   const requestHeaders=new Headers(init?.headers??input?.headers);
   const phase=fs.readFileSync(path.join(process.env.FINANCEOS_DATA_DIR,"fixture-phase"),"utf8");
   const result=fixtureResponse(url,init?.method??input?.method??"GET",requestHeaders.get("authorization"),phase,process.env.FINANCEOS_BENCHMARK_CALENDAR_ISO.slice(0,10));
   return result instanceof Response?result:Response.json(result);
 };
}
