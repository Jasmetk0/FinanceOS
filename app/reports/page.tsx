import {KrakenTradeAudit} from "@/components/kraken-trade-audit";
import Link from "next/link";
import {Trading212CashAudit} from "@/components/trading212-cash-audit";
import { Pill, SectionCard } from "@/components/ui";
import { FifoEvidenceExplorer } from "@/components/fifo-evidence-explorer";
import { AnnualReportsExplorer } from "@/components/annual-reports-explorer";
import { MonthlyIncomeExplorer } from "@/components/monthly-income-explorer";
import { readMonthlyIncomeEvidence } from "@/lib/server/monthly-income-evidence";
import { getDb } from "@/lib/server/db";
import { getAnnualReports } from "@/lib/server/reports";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default function ReportsPage() {
  const data = getAnnualReports();
  const income=readMonthlyIncomeEvidence(getDb(),new Date().toISOString().slice(0,10));
  return (
    <main className="mx-auto w-full max-w-[1500px] p-4 sm:p-6 lg:p-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <Pill>{data.years.length} {data.years.length === 1 ? "rok" : data.years.length > 1 && data.years.length < 5 ? "roky" : "let"} historie</Pill>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">Reporty</h1>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-[var(--muted)] sm:text-base">
            Porovnávej roky a platformy v přehledných souhrnech. Report je podklad z uložených transakcí, nikoliv automaticky hotové daňové přiznání.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/transactions" prefetch={false} className="finance-action">Historie transakcí ↗</Link>
          <a href="/api/export/annual-report" className="finance-action finance-action-primary">Export kompletního reportu (.csv) ↓</a>
        </div>
      </div>

      <div className="mt-5">
        <SectionCard title="Dividendy a úroky" subtitle="Měsíční evidence investičních příjmů a samostatných odměn">
          <MonthlyIncomeExplorer {...income}/>
          <div className="mt-4"><Link href="/simulator#passive-income-projection" prefetch={false} className="finance-action">Modelovat budoucí pasivní příjmy →</Link></div>
        </SectionCard>
      </div>

      <div className="mt-5">
        <SectionCard title="Roční finanční přehled" subtitle="Interaktivní filtry roku a platformy, kompaktní tabulky a mobilní karty">
          <AnnualReportsExplorer data={data} />
        </SectionCard>
      </div>

      <div className="mt-5"><SectionCard title="Audit částek Trading 212" subtitle="Zdroj peněžních hodnot a diagnostika"><Trading212CashAudit years={data.years} asOf={income.asOf}/></SectionCard></div>
      <div className="mt-5"><SectionCard title="Audit směn Kraken" subtitle="Samostatné účetní pohyby bez dvojího započítání"><KrakenTradeAudit years={data.years} asOf={income.asOf}/></SectionCard></div>
      <div className="mt-5"><SectionCard title="Evidence nákupních lotů" subtitle="Pracovní FIFO párování, nikoli výpočet daně"><FifoEvidenceExplorer years={data.years} asOf={income.asOf}/></SectionCard></div>
      <div className="mt-4 rounded-2xl border border-[var(--warning)]/20 bg-[var(--warning)]/[.04] px-4 py-4">
        <p className="text-[13px] font-semibold text-[var(--warning)]">Důležité pro daňovou interpretaci</p>
        <p className="mt-2 max-w-5xl text-[12px] leading-6 text-[var(--muted)]">
          FinanceOS pouze sčítá doložené transakce a zobrazuje známé CZK převody. Neurčuje českou daňovou povinnost,
          časový ani hodnotový test a nerozhoduje, jaké náklady lze uplatnit.
          Celkové příjmy z prodejů nejsou stejné jako realizovaný zisk.
          Pokud chybí CZK převody, souhrn je neúplný.
        </p>
      </div>
    </main>
  );
}
