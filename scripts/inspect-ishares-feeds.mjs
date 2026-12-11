import {pathToFileURL} from "node:url";
import {ISHARES_FEEDS,fetchIsharesHoldings} from "../lib/xray/auto-ishares.ts";

// Public, allowlisted feeds only. No account data, database or API credentials.
export async function inspectIsharesFeeds({fetchImpl=fetch,now=()=>new Date(),feeds=ISHARES_FEEDS}={}){
 const checkedAt=now().toISOString();
 const today=checkedAt.slice(0,10);
 const results=[];
 for(const feed of feeds){
  let httpStatus=null,transportFailed=false;
  try{
   const result=await fetchIsharesHoldings(feed,feed.isin,true,async(url,init)=>{
    try{
     const response=await fetchImpl(url,init);
     httpStatus=response.status;
     return response;
    }catch(error){transportFailed=true;throw error;}
   },{cachePolicy:"diagnostic"});
   const dates=[...new Set(result.rows.map(row=>row.asOf))];
   const asOf=dates.length===1?dates[0]:null;
   const ageDays=asOf===null?null:Math.round((Date.parse(today)-Date.parse(asOf))/86400000);
   const weightPct=result.rows.reduce((sum,row)=>sum+row.weightPct,0);
   if(ageDays===null||!Number.isFinite(ageDays)||ageDays<0||!Number.isFinite(weightPct))throw Error("Invalid validated holdings summary");
   results.push({isin:feed.isin,productId:feed.productId,status:ageDays>7?"stale":"validated",httpStatus,sourceUrl:result.sourceUrl,asOf,ageDays,rows:result.rows.length,weightPct:Math.round(weightPct*10000)/10000});
  }catch{
   // Never include upstream HTML, arbitrary exception messages or response headers.
   const status=transportFailed?"network-error":httpStatus!==null&&httpStatus>=300&&httpStatus<400?"redirect-refused":httpStatus!==null&&httpStatus>=400?"http-error":"validation-error";
   results.push({isin:feed.isin,productId:feed.productId,status,httpStatus,sourceUrl:null,asOf:null,ageDays:null,rows:null,weightPct:null});
  }
 }
 return {format:"financeos-ishares-diagnostics-v1",checkedAt,staleAfterDays:7,results};
}
export function diagnosticsExitCode(report){
 return report.results.length>0&&report.results.every(row=>row.status==="validated")?0:1;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 if(process.argv.length!==2){
   console.error("Usage: node scripts/inspect-ishares-feeds.mjs");
   process.exitCode=2;
 }else{
   const report=await inspectIsharesFeeds();
   console.log(JSON.stringify(report,null,2));
   process.exitCode=diagnosticsExitCode(report);
 }
}
