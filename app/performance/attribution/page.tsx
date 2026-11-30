import Link from "next/link";
import {Pill} from "@/components/ui";
import {PositionAttribution} from "@/components/position-attribution";
import {readPositionAttribution} from "@/lib/server/position-attribution";
import {getDb} from "@/lib/server/db";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export default function AttributionPage(){
 const data=readPositionAttribution(getDb());
 return <main className="mx-auto w-full max-w-[1500px] p-4 sm:p-6 lg:p-8">
   <Pill>Evidence · otevřené pozice · transakční toky</Pill>
   <div className="mt-3 flex flex-wrap items-end justify-between gap-3"><div><h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Rozklad P/L</h1><p className="mt-2 max-w-3xl text-sm text-[var(--muted)]">Které instrumenty nesou doložený nerealizovaný zisk nebo ztrátu? Samostatně evidované dividendy, úroky a poplatky. Nejde o kompletní historickou atribuci výnosů.</p></div><Link prefetch={false} href="/investments" className="finance-action">← Investice</Link></div>
   <div className="mt-5"><PositionAttribution data={data}/></div>
 </main>;
}
