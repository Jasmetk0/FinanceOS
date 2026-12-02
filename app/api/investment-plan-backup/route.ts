import {NextResponse} from "next/server";
import {localOnly} from "@/lib/server/local-only";
import {getDb} from "@/lib/server/db";
import {readInvestmentPlanBackup,writeInvestmentPlanBackup,PlanBackupConflict} from "@/lib/server/investment-plan-backup";

export const runtime="nodejs";
export const dynamic="force-dynamic";
const headers={"Cache-Control":"no-store"};
const json=(value:unknown,status=200)=>NextResponse.json(value,{status,headers});
function guard(request:Request){
  const blocked=localOnly(request);
  if(blocked)return blocked;
  const origin=request.headers.get("origin");
  if(origin){
    try{
      const url=new URL(origin);
      if(url.host!==request.headers.get("host")||!["http:","https:"].includes(url.protocol))return json({error:"Cross-origin request rejected."},403);
    }catch{return json({error:"Invalid origin."},400);}
  }
  return null;
}
export async function GET(request:Request){
  const blocked=guard(request);if(blocked)return blocked;
  try{return json(readInvestmentPlanBackup(getDb()));}
  catch{return json({error:"Záloha plánů je nečitelná nebo nedostupná."},500);}
}
export async function POST(request:Request){
  const blocked=guard(request);if(blocked)return blocked;
  if(!request.headers.get("content-type")?.toLowerCase().startsWith("application/json"))return json({error:"Vyžaduje se JSON."},415);
  if(Number(request.headers.get("content-length")||0)>2000000)return json({error:"Záloha je příliš velká."},413);
  let input:unknown;
  try{
    const raw=await request.text();
    if(Buffer.byteLength(raw,"utf8")>2000000)return json({error:"Záloha je příliš velká."},413);
    input=JSON.parse(raw);
  }catch{return json({error:"Neplatný JSON."},400);}
  if(!input||typeof input!=="object")return json({error:"Neplatná záloha."},400);
  const body=input as Record<string,unknown>;
  const rev=body.expectedRevision;
  if(rev!==null&&(typeof rev!=="string"||!/^\w{64}$/.test(rev)))return json({error:"Chybí revize zálohy."},400);
  try{return json(writeInvestmentPlanBackup(getDb(),body.snapshot,rev));}
  catch(error){
    if(error instanceof PlanBackupConflict)return json({error:error.message},409);
    if(error instanceof RangeError)return json({error:error.message},400);
    return json({error:"Zálohu se nepodařilo uložit."},500);
  }
}
