import {NextResponse} from "next/server";
import {localOnly} from "@/lib/server/local-only";
import {getDb} from "@/lib/server/db";
import {validCalendarDate} from "@/lib/shared/time-machine";
import {readDividendInstrumentEvidence} from "@/lib/server/dividend-instrument-evidence";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const headers={"Cache-Control":"private, no-store"};
export async function GET(request:Request){
 const blocked=localOnly(request);if(blocked)return blocked;
 const asOf=new URL(request.url).searchParams.get("asOf")??"";
 if(!validCalendarDate(asOf)||asOf<"1901-01-01"||asOf>new Date().toISOString().slice(0,10))return NextResponse.json({error:"Neplatné datum."},{status:400,headers});
 try{return NextResponse.json(readDividendInstrumentEvidence(getDb(),asOf),{headers});}
 catch{return NextResponse.json({error:"Dividendovou evidenci se nepodařilo načíst."},{status:500,headers});}
}
