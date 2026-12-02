import {fetchCsuAnnualCpi} from "./csu-annual-cpi-fetch.mjs";
import {parseCsuAnnualCpi} from "../shared/csu-annual-cpi-parser.mjs";

const DEFAULT_TTL_MS=24*60*60*1000;
const DEFAULT_RETRY_MS=15*60*1000;

// Revalidate the normalized response before retaining it. No provider payload,
// database, credentials, or user data are kept by this process-local cache.
function validateResult(result,checkedAt){
  if(result?.status!=="ok"||result.httpStatus!==200||result.checkedAt!==checkedAt)return null;
  const data=result.data;
  if(data?.dataset!=="CEN0101H"||data.indicator!=="6134J06"||data.selection!=="CEN0101HT01"||
     !Array.isArray(data.rows)||data.rows.length<29||data.rows.length>100)return null;
  try{
    const rows=data.rows;
    if(!rows.every((row,i)=>row?.year===1997+i))return null;
    const verified=parseCsuAnnualCpi({
      class:"dataset",version:"2.0",source:"DataStat – databáze ČSÚ",
      updated:data.updated,id:["Uz0","CasR","IndicatorType"],size:[1,rows.length,1],
      dimension:{
        Uz0:{category:{index:{CZ:0}}},
        CasR:{category:{index:Object.fromEntries(rows.map((row,i)=>[String(row.year),i]))}},
        IndicatorType:{category:{index:{"6134J06":0},unit:{"6134J06":{symbol:"%",decimals:1}}}}
      },
      value:rows.map(row=>row.ratePct),status:{}
    },checkedAt.slice(0,10));
    if(Date.parse(verified.updated)>Date.parse(checkedAt))return null;
    return verified;
  }catch{return null;}
}

/** Explicit refresh/read service. No timers, disk writes or plan mutations.
 * A failed attempt never renews the successful observation timestamp.
 * Older, truncated, or conflicting same-revision evidence is rejected.
 * Concurrent refreshes share one request. Restart clears this cache.
 */
export function createCsuAnnualCpiCache({
  load=fetchCsuAnnualCpi,now=()=>new Date(),
  ttlMs=DEFAULT_TTL_MS,retryMs=DEFAULT_RETRY_MS
}={}){
  if(!Number.isSafeInteger(ttlMs)||ttlMs<=0||!Number.isSafeInteger(retryMs)||retryMs<=0)
    throw Error("Invalid CPI cache policy");
  let saved=null,lastAttempt=null,inFlight=null;
  function clock(){const t=now().getTime();if(!Number.isFinite(t))throw Error("Invalid CPI cache clock");return t;}
  function snapshot(t){
    const usable=saved&&t>=saved.time&&Date.parse(saved.data.updated)<=t;
    const fresh=usable&&t-saved.time<ttlMs;
    return {
      status:usable?(fresh&&lastAttempt?.status==="ok"?"fresh":"retained"):"unavailable",
      data:usable?structuredClone(saved.data):null,
      verifiedAt:usable?new Date(saved.time).toISOString():null,
      lastAttempt:lastAttempt&&t>=lastAttempt.time?{status:lastAttempt.status,checkedAt:new Date(lastAttempt.time).toISOString()}:null
    };
  }
  async function get({refresh=false}={}){
    const t=clock();
    if(inFlight){await inFlight;return snapshot(clock());}
    if(!refresh&&saved&&t>=saved.time&&t-saved.time<ttlMs&&lastAttempt?.status==="ok")return snapshot(t);
    if(lastAttempt&&t>=lastAttempt.time&&t-lastAttempt.time<retryMs)return snapshot(t);
    const checkedAt=new Date(t).toISOString();
    inFlight=(async()=>{
      let result;
      try{result=await load({now:()=>new Date(t)});}catch{result=null;}
      const data=validateResult(result,checkedAt);
      let status="validation-error";
      if(!data){
        if(["network-error","http-error","timeout","validation-error"].includes(result?.status))status=result.status;
        else if(result===null)status="network-error";
      }else if(saved&&(
        Date.parse(data.updated)<Date.parse(saved.data.updated)||
        data.rows.length<saved.data.rows.length||
        (Date.parse(data.updated)===Date.parse(saved.data.updated)&&JSON.stringify(data.rows)!==JSON.stringify(saved.data.rows))
      ))status="revision-rejected";
      else{
        saved={data,time:t};status="ok";
      }
      lastAttempt={status,time:t};
    })();
    try{await inFlight;}finally{inFlight=null;}
    return snapshot(clock());
  }
  return {get,peek:()=>snapshot(clock())};
}
