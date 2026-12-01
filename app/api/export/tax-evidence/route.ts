import {NextResponse} from "next/server";
import {localOnly} from "@/lib/server/local-only";
import {getDb} from "@/lib/server/db";
import {buildTaxEvidenceExport} from "@/lib/server/tax-evidence-export";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const headers={"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"};
export async function GET(request:Request){
 const blocked=localOnly(request);if(blocked)return blocked;
 const today=new Date().toISOString().slice(0,10),raw=new URL(request.url).searchParams.get("year")??"",year=Number(raw);
 if(!/^\d{4}$/.test(raw)||year<1900||year>Number(today.slice(0,4)))return NextResponse.json({error:"Neplatný rok."},{status:400,headers});
 try{
   const asOf=year===Number(today.slice(0,4))?today:raw+"-12-31";
   const data=buildTaxEvidenceExport(getDb(),year,asOf);
   return new Response(JSON.stringify(data,null,2),{headers:{...headers,"Content-Type":"application/json; charset=utf-8","Content-Disposition":'attachment; filename="financeos-tax-evidence-'+year+'-'+asOf+'.json"'}});
 }catch{return NextResponse.json({error:"Export se nepodařilo vytvořit."},{status:500,headers});}
}
