import {NextResponse} from "next/server";
import {localOnly} from "@/lib/server/local-only";
import {getDb} from "@/lib/server/db";
import {readTrading212CashAudit} from "@/lib/server/trading212-cash-audit";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const headers={"Cache-Control":"private, no-store"};
export async function GET(request:Request){
 const blocked=localOnly(request);if(blocked)return blocked;
 const today=new Date().toISOString().slice(0,10),raw=new URL(request.url).searchParams.get("year")??"",year=Number(raw);
 if(!/^\d{4}$/.test(raw)||year<1900||year>Number(today.slice(0,4)))return NextResponse.json({error:"Neplatný rok."},{status:400,headers});
 try{return NextResponse.json(readTrading212CashAudit(getDb(),year,year===Number(today.slice(0,4))?today:raw+"-12-31"),{headers});}
 catch{return NextResponse.json({error:"Audit se nepodařilo načíst."},{status:500,headers});}
}
