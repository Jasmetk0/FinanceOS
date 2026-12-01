import {NextResponse} from "next/server";
import {localOnly} from "@/lib/server/local-only";
import {getDb} from "@/lib/server/db";
import {validCalendarDate} from "@/lib/shared/time-machine";
import {readHistoricalSaleScenarios} from "@/lib/server/historical-sale-scenarios";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const headers={"Cache-Control":"private, no-store"};
export async function GET(request:Request){
 const blocked=localOnly(request);if(blocked)return blocked;
 const date=new URL(request.url).searchParams.get("date")??"";
 if(!validCalendarDate(date)||date>new Date().toISOString().slice(0,10))return NextResponse.json({error:"Neplatné datum."},{status:400,headers});
 try{return NextResponse.json({date,...readHistoricalSaleScenarios(getDb(),date)},{headers});}
 catch{return NextResponse.json({error:"Scénáře se nepodařilo načíst."},{status:500,headers});}
}
