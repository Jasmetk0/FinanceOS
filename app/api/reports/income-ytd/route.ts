import {NextResponse} from "next/server";
import {localOnly} from "@/lib/server/local-only";
import {getDb} from "@/lib/server/db";
import {validCalendarDate} from "@/lib/shared/time-machine";
import {incomeYtdWindows} from "@/lib/shared/income-ytd";
import {readIncomeWindowEvidence} from "@/lib/server/monthly-income-evidence";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const headers={"Cache-Control":"private, no-store"};
export async function GET(request:Request){
 const blocked=localOnly(request);if(blocked)return blocked;
 const asOf=new URL(request.url).searchParams.get("asOf")??"";
 if(!validCalendarDate(asOf)||asOf<"1901-01-01"||asOf>new Date().toISOString().slice(0,10))return NextResponse.json({error:"Neplatné datum."},{status:400,headers});
 try{const windows=incomeYtdWindows(asOf);return NextResponse.json({asOf,windows,...readIncomeWindowEvidence(getDb(),windows)},{headers});}
 catch{return NextResponse.json({error:"Porovnání se nepodařilo načíst."},{status:500,headers});}
}
