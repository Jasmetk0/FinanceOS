"use strict";
// Test-only preload, never imported by application runtime.
// eslint-disable-next-line @typescript-eslint/no-require-imports -- Node CommonJS preload
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto");
const secret=Buffer.from("synthetic-kraken-secret").toString("base64");
function fixtureResponse(url,method,headers,body,phase,asOf){
 if(url.origin==="https://www.cnb.cz"){
  if(url.pathname.endsWith("/daily.txt"))return new Response("Fixture fixing\nCountry|Currency|Amount|Code|Rate\nEMU|euro|1|EUR|25");
  if(url.pathname.endsWith("/year.txt")&&url.searchParams.get("year")===asOf.slice(0,4)){
   const [y,m,d]=asOf.split("-");return new Response("Date|1 EUR\n"+d+"."+m+"."+y+"|25");
  }
  throw Error("Unexpected synthetic CNB endpoint");
 }
 if(url.origin!=="https://api.kraken.com")throw Error("Unexpected mock host");
 const p=url.pathname;
 const wrap=result=>({error:[],result});
 const time=i=>Date.parse(asOf+"T10:"+String(i).padStart(2,"0")+":00Z")/1000;
 const ledger=(type,asset,amount,fee,i,refid,balance)=>({type,asset,amount,fee,balance,time:time(i),refid,subtype:""});
 if(p.startsWith("/0/private/")){
  if(method!=="POST"||headers.get("API-Key")!=="synthetic-kraken-key")throw Error("Unexpected Kraken credentials");
  const params=new URLSearchParams(body),nonce=params.get("nonce");
  const digest=crypto.createHash("sha256").update(nonce+params.toString()).digest();
  const expected=crypto.createHmac("sha512",Buffer.from(secret,"base64")).update(Buffer.concat([Buffer.from(p),digest])).digest("base64");
  if(!nonce||headers.get("API-Sign")!==expected)throw Error("Incorrect synthetic Kraken signature");
  if(p.endsWith("/GetApiKeyInfo"))return wrap({permissions:["query-funds","query-closed-trades","query-ledger"]});
  if(p.endsWith("/BalanceEx")){
   if(phase==="bad-balance")return wrap({ZEUR:{balance:"598"},XXBT:{balance:"not-a-number"}});
   if(phase==="missing-market")return wrap({ZEUR:{balance:"598"},XXBT:{balance:"0.0089"},UNLISTED:{balance:"1"}});
   if(phase==="snapshot-write-failure")return wrap({ZEUR:{balance:"700"},XXBT:{balance:"0.01"}});
   return wrap({ZEUR:{balance:"598"},XXBT:{balance:"0.0089"}});
  }
  if(p.endsWith("/Earn/Allocations"))return wrap({items:[]});
  if(p.endsWith("/DepositStatus")||p.endsWith("/WithdrawStatus"))return wrap([]);
  if(p.endsWith("/TradesHistory")){
   if(params.get("with_cursor")!=="true"||params.get("limit")!=="50"||params.has("ofs")||params.has("cursor"))throw Error("Unexpected trade pagination");
   return wrap({count:0,trades:{T1:{pair:"XXBTZEUR",type:"buy",time:time(1),vol:phase==="bad-trade"?"invalid":"0.01",price:"40000",cost:"400",fee:"2",margin:"0",leverage:"none"}},cursor:{next:null}});
  }
  if(p.endsWith("/Ledgers")){
   if(params.get("with_cursor")!=="true"||params.has("ofs"))throw Error("Unexpected ledger pagination");
   const cursor=params.get("cursor");
   if(cursor===null)return wrap({count:null,ledger:{D1:ledger("deposit","ZEUR","1000","0",0,"D","1000"),L1:ledger("trade","XXBT","0.01","0",1,"T1","0.01")},cursor:{next:"ledger-next"}});
   if(cursor==="ledger-next"){
    if(phase==="malformed")return wrap({count:null,ledger:{},cursor:{next:"ledger-more"}});
    const withdrawal=ledger("withdrawal","XXBT","-0.001","0.0001",2,"W","0.0089");
    if(phase==="bad-amount")withdrawal.amount="";
    return wrap({count:null,ledger:{L2:ledger("trade","ZEUR","-400","2",1,"T1","598"),W1:withdrawal},cursor:{next:null}});
   }
   throw Error("Unexpected ledger cursor");
  }
 }
 if(method==="GET"&&p==="/0/public/AssetPairs")return wrap({XXBTZEUR:{base:"XXBT",quote:"ZEUR",altname:"XBTEUR",wsname:"XBT/EUR"}});
 if(method==="GET"&&p==="/0/public/Ticker"&&url.searchParams.get("pair")==="XBTEUR")return wrap({XXBTZEUR:{c:phase==="bad-ticker"?[]:["50000","1"]}});
 if(method==="GET"&&(p==="/funding/v1/deposits"||p==="/funding/v1/withdrawals")){
  if(headers.get("API-Key")!=="synthetic-kraken-key")throw Error("Unexpected funding credentials");
  return p.endsWith("/deposits")?{deposits:[],next_cursor:null}:{withdrawals:[],next_cursor:null};
 }
 throw Error("Unexpected synthetic Kraken endpoint "+method+" "+p);
}
module.exports={fixtureResponse,secret};
if(process.env.FINANCEOS_DATA_DIR?.includes("financeos-bench-kraken-")){
 const original=globalThis.fetch;
 globalThis.fetch=async (input,init)=>{
   const url=new URL(typeof input==="string"||input instanceof URL?String(input):input.url);
   if(url.protocol==="http:"&&url.hostname==="127.0.0.1")return original(input,init);
   const phase=fs.readFileSync(path.join(process.env.FINANCEOS_DATA_DIR,"fixture-phase"),"utf8");
   const result=fixtureResponse(url,init?.method??input?.method??"GET",new Headers(init?.headers??input?.headers),init?.body,phase,process.env.FINANCEOS_BENCHMARK_CALENDAR_ISO.slice(0,10));
   return result instanceof Response?result:Response.json(result);
 };
}
