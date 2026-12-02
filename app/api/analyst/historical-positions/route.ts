import {localOnly} from "@/lib/server/local-only";
import {getDb} from "@/lib/server/db";
import {readHistoricalInstrumentEvidence} from "@/lib/server/historical-instrument-evidence";
import {buildHistoricalPositionEvidence,parseHistoricalPositions} from "@/lib/shared/historical-positions";
import {validCalendarDate} from "@/lib/shared/time-machine";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const headers={"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"};
export async function GET(request:Request){
 const blocked=localOnly(request);if(blocked)return blocked;
 const params=new URL(request.url).searchParams;
 const start=params.get("start")??"",end=params.get("end")??"";
 if([...params.keys()].some(k=>k!=="start"&&k!=="end")||params.getAll("start").length!==1||params.getAll("end").length!==1||
 !validCalendarDate(start)||!validCalendarDate(end)||start<"1900-01-01"||start>=end||end>new Date().toISOString().slice(0,10))
   return Response.json({error:"Neplatná historická data."},{status:400,headers});
 try{
   const db=getDb(),evidence=buildHistoricalPositionEvidence(start,end,readHistoricalInstrumentEvidence(db,start),readHistoricalInstrumentEvidence(db,end));
   parseHistoricalPositions(evidence,start,end);
   return Response.json(evidence,{headers});
 }catch{return Response.json({error:"Historické pozice nelze bezpečně porovnat."},{status:500,headers});}
}
