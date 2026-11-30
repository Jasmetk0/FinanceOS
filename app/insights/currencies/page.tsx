import Link from "next/link";
import {Pill} from "@/components/ui";
import {CurrencyEvidencePanel} from "@/components/currency-evidence-panel";
import {readCurrencyEvidence} from "@/lib/server/currency-evidence";
import {getDb} from "@/lib/server/db";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export default function CurrencyInsightsPage(){
 return <main className="mx-auto w-full max-w-[1500px] p-4 sm:p-6 lg:p-8">
   <Pill>Analýzy · evidované měny</Pill>
   <div className="mt-3 flex flex-wrap items-end justify-between gap-3"><div><h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Měny instrumentů a ocenění</h1><p className="mt-2 max-w-3xl text-sm text-[var(--muted)]">Dvě odlišné měnové klasifikace stejných pozic. Bez domýšlení ekonomické expozice.</p></div><Link prefetch={false} href="/insights" className="finance-action">← Analýzy</Link></div>
   <div className="mt-5"><CurrencyEvidencePanel data={readCurrencyEvidence(getDb())}/></div>
 </main>;
}
