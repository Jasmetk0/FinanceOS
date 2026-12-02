import {NextResponse} from "next/server";
import {localOnly} from "@/lib/server/local-only";
import {getDb} from "@/lib/server/db";
import {validCalendarDate} from "@/lib/shared/time-machine";
import {readHistoricalInstrumentEvidence} from "@/lib/server/historical-instrument-evidence";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const headers={"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"};
export async function GET(request:Request){
 const blocked=localOnly(request);if(blocked)return blocked;
 const params=new URL(request.url).searchParams;
 const date=params.get("date")??"";
 if([...params.keys()].some(key=>key!=="date")||params.getAll("date").length!==1||!validCalendarDate(date)||date>new Date().toISOString().slice(0,10))
   return NextResponse.json({error:"Neplatné historické datum."},{status:400,headers});
 try{return NextResponse.json({date,rows:readHistoricalInstrumentEvidence(getDb(),date)},{headers});}
 catch{return NextResponse.json({error:"Historickou evidenci se nepodařilo načíst."},{status:500,headers});}
}
