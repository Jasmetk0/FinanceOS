"use strict";
// eslint-disable-next-line @typescript-eslint/no-require-imports -- isolated benchmark preload
const fs=require("node:fs"),path=require("node:path");
const remoteErrorMarker="SYNTHETIC_PHANTOM_RPC_SECRET_123";
const address="A".repeat(44),signatures=["B".repeat(88),"C".repeat(88),"D".repeat(88)];
function fixtureResponse(url,init,phase,asOf){
 if(url.origin==="https://www.cnb.cz"&&url.pathname.endsWith("/daily.txt"))return new Response("Fixture fixing\nCountry|Currency|Amount|Code|Rate\nUSA|dollar|1|USD|20");
 if(url.origin==="https://api.kraken.com"&&url.pathname==="/0/public/Ticker"&&url.searchParams.get("pair")==="SOLUSD")return {error:[],result:{SOLUSD:{c:["100","1"]}}};
 if(url.origin!=="https://api.mainnet-beta.solana.com"||init?.method!=="POST")throw Error("Unexpected synthetic endpoint");
 const {method,params}=JSON.parse(init.body);
 const reply=result=>({jsonrpc:"2.0",id:1,result});
 if(method==="getBalance"&&params[0]===address)return reply({value:2000000000});
 if(method==="getTokenAccountsByOwner"&&params[0]===address){
   if(phase==="token-error"&&params[1].programId.startsWith("Tokenz"))return {jsonrpc:"2.0",id:1,error:{code:-1,message:"Synthetic token program outage "+remoteErrorMarker}};
   return reply({value:[]});
 }
 if(method==="getSignaturesForAddress"&&params[0]===address){
   if(params[1].before)return reply([]);
   return reply(signatures.map((signature,i)=>({signature,blockTime:Date.parse(asOf+"T10:0"+i+":00Z")/1000,err:null})).reverse());
 }
 if(method==="getTransaction"){
   const i=signatures.indexOf(params[0]);
   if(i===2)return reply(null);
   if(i===0||i===1)return reply({transaction:{message:{accountKeys:[address]}},meta:{err:i===1?{InstructionError:[0,"Custom"]}:null,preBalances:[0],postBalances:[2000000000],preTokenBalances:[],postTokenBalances:[]}});
 }
 throw Error("Unexpected synthetic Solana RPC method "+method);
}
module.exports={address,signatures,remoteErrorMarker};
if(process.env.FINANCEOS_DATA_DIR?.includes("financeos-bench-phantom-")){
 const original=globalThis.fetch;
 globalThis.fetch=async (input,init)=>{
   const url=new URL(typeof input==="string"||input instanceof URL?String(input):input.url);
   if(url.protocol==="http:"&&url.hostname==="127.0.0.1")return original(input,init);
   const phase=fs.readFileSync(path.join(process.env.FINANCEOS_DATA_DIR,"fixture-phase"),"utf8");
   const result=fixtureResponse(url,init,phase,process.env.FINANCEOS_BENCHMARK_CALENDAR_ISO.slice(0,10));
   return result instanceof Response?result:Response.json(result);
 };
}
