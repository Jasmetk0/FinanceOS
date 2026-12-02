import {NextResponse} from "next/server";
import {localOnly} from "@/lib/server/local-only";
import {getDb} from "@/lib/server/db";
import {incomeCalendarMonths,readDailyIncomeEvidence} from "@/lib/server/monthly-income-evidence";
import {incomeCalendarWindow} from "@/lib/shared/income-calendar";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const headers={"Cache-Control":"private, no-store"};
export async function GET(request:Request){
 const blocked=localOnly(request);if(blocked)return blocked;
 const params=new URL(request.url).searchParams;
 const asOf=params.get("asOf")??"",month=params.get("month")??"";
 const window=incomeCalendarWindow(month,asOf);
 if(!window||asOf>new Date().toISOString().slice(0,10)||!incomeCalendarMonths(asOf).includes(month))return NextResponse.json({error:"Neplatné období."},{status:400,headers});
 try{return NextResponse.json({asOf,month,rows:readDailyIncomeEvidence(getDb(),window.from,window.through)},{headers});}
 catch{return NextResponse.json({error:"Kalendář se nepodařilo načíst."},{status:500,headers});}
}
