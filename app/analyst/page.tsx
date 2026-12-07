import { Pill, SectionCard } from "@/components/ui";
import { AnalysisNavigation, AnalysisDisclosure } from "@/components/analysis-disclosure";
import { HistoricalConcentration } from "@/components/historical-concentration";
import { CapitalActivity } from "@/components/capital-activity";
import { TradeActivity } from "@/components/trade-activity";
import { CashFlowComparison } from "@/components/cash-flow-comparison";
import { LocalAnalyst } from "@/components/local-analyst";
import { AiChatWorkspace } from "@/components/ai-chat-workspace";
import { LocalModelProbe } from "@/components/local-model-probe";
import { benchmarkManifest } from "@/lib/server/ai-benchmark-case";
import { AiModelCenter } from "@/components/ai-model-center";
import { isPreviewMode } from "@/lib/server/preview-policy";
import { configuredApprovedModel,parseLocalModelName } from "@/lib/server/local-model-probe";
import { getAiContextPreview } from "@/lib/server/ai-context-preview";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default function AnalystPage() {
  const preview = getAiContextPreview();

  return (
    <main className="mx-auto w-full max-w-[1400px] p-4 sm:p-6 lg:p-8">
      <Pill>Experimentální lokální model · volitelný</Pill>
      <div className="mt-3">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
          AI analytik
        </h1>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-[var(--muted)] sm:text-base">
          FinanceOS připravuje lokální kontext pro budoucí AI analytiku. Výchozí export obsahuje osobní finanční souhrny, nikoli deník nebo jednotlivé transakce. Před sdílením vždy zkontroluj stažený soubor.
        </p>
      </div>

      <section className="mt-7">
        <SectionCard title="FinanceOS Intelligence" subtitle="Experimentální konverzace · lokální model">
          <AiChatWorkspace model={configuredApprovedModel()}/>
        </SectionCard>
      </section>
      <section className="mt-4"><SectionCard title="Centrum lokálních modelů" subtitle="Dostupnost · konfigurace · syntetické evaluace"><AiModelCenter enabled={!isPreviewMode()&&process.env.FINANCEOS_LOCAL_MODEL_ENABLED==="1"} configuredModel={parseLocalModelName(process.env.FINANCEOS_LOCAL_MODEL)} financialModel={configuredApprovedModel()} manifest={benchmarkManifest()}/></SectionCard></section>
      <AnalysisNavigation/>

      <section id="analysis-summary" className="mt-7 scroll-mt-24 lg:scroll-mt-36">
        <SectionCard title="Lokální analytický přehled" subtitle="Pravidlové vyhodnocení · bez externího modelu">
          <LocalAnalyst approvedModel={configuredApprovedModel()}/>
        </SectionCard>
      </section>
      <AnalysisDisclosure id="analysis-cashflow" title="Peněžní toky"><CashFlowComparison/></AnalysisDisclosure>
      <AnalysisDisclosure id="analysis-trades" title="Nákupy a prodeje"><TradeActivity/></AnalysisDisclosure>
      <AnalysisDisclosure id="analysis-capital" title="Vklady a výběry"><CapitalActivity/></AnalysisDisclosure>
      <AnalysisDisclosure id="analysis-concentration" title="Historická koncentrace"><HistoricalConcentration asOf={new Date().toISOString().slice(0,10)}/></AnalysisDisclosure>
      <section className="mt-4">
        <SectionCard title="Lokální jazykový model" subtitle="Experimentální test spojení · pouze syntetický příklad">
          <LocalModelProbe/>
        </SectionCard>
      </section>
      <section className="mt-4 grid gap-4 xl:grid-cols-[minmax(0,1.2fr)_minmax(320px,0.8fr)]">
        <SectionCard title="AI context" subtitle="FinanceOS AI Context v2 · volitelný rozsah">
          <div className="grid gap-3 sm:grid-cols-2">
            <Metric
              label="Účty"
              value={String(preview.accounts)}
            />
            <Metric
              label="Investiční pozice"
              value={String(preview.holdings)}
            />
            <Metric
              label="Detail transakcí"
              value="Volitelný"
            />
            <Metric
              label="Uložené snímky účtů"
              value={String(preview.snapshots)}
            />
          </div>

          <p className="mt-3 text-xs text-[var(--muted)]">Počet uložených snímků účtů není počet časových bodů agregovaného grafu. Export se sestaví až po stisknutí tlačítka.</p>
          <form action="/api/export/ai-context" method="get" className="mt-5 space-y-3">
            <fieldset className="space-y-3">
              <legend className="text-sm font-semibold">Volitelné citlivé sekce</legend>
              <p className="text-xs text-[var(--muted)]">Souhrn portfolia, pozice, výkonnost, měsíční souhrny cash flow, plán a historie hodnot jsou součástí každého exportu.</p>
              {[
                ["transactions", "Posledních až 250 transakcí", "Bez poznámek, externích ID a názvů účtů v jednotlivých transakcích."],
                ["journal", "Investiční deník (až 100 záznamů)", "Obsahuje vlastní texty, které mohou být citlivé."],
                ["providerDetails", "Podrobnosti poskytovatelů", "Může zahrnovat informace o kartových platbách a obchodnících."],
                ["cashFlowLabels", "Kategorie a zdroje cash flow", "Souhrny podle vlastních názvů příjmů a výdajů z celé evidované historie; mohou obsahovat citlivý text."],
              ].map(([name,label,description]) => (
                <label key={name} className="flex items-start gap-3 rounded-xl border border-white/10 p-3 text-sm">
                  <input type="checkbox" name={name} value="1" className="mt-1 accent-[var(--accent)]" />
                  <span>{label}<span className="mt-1 block text-xs text-[var(--muted)]">{description}</span></span>
                </label>
              ))}
            </fieldset>
            <button type="submit" className="inline-flex rounded-xl bg-[var(--accent)] px-4 py-2.5 text-sm font-semibold text-[#07100d]">
              Stáhnout AI kontext
            </button>
          </form>
          <div className="mt-4 text-xs text-[var(--muted)]">
            <a href="/api/export" className="underline">Kompletní záloha</a> – není určena k běžnému sdílení s AI.
          </div>
        </SectionCard>

        <SectionCard title="Privacy contract">
          <ul className="space-y-3 text-sm leading-6 text-[var(--muted)]">
            <li>✓ API secrets: not included</li>
            <li>✓ Encryption key: not included</li>
            <li>✓ Raw provider payloads: not included</li>
            <li>✓ Portfolio analytics: included</li>
            <li>✓ Diagnostic warnings: fixed summaries, without original provider error text</li>
            <li>✓ Transaction details, journal, provider details and cash-flow labels: opt-in</li>
            <li>⚠ The export is not anonymous. Account names and internal IDs are replaced with export-local aliases; financial amounts and asset labels remain included.</li>
          </ul>
        </SectionCard>
      </section>

      <section className="mt-4">
        <SectionCard
          title="What the future AI layer can ask FinanceOS"
          subtitle="The underlying data functions are already separated from provider credentials"
        >
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {[
              "Zhodnoť moje investiční chování za poslední rok.",
              "Jak se změnila koncentrace portfolia?",
              "Kolik z růstu majetku jsou vklady a kolik výnos?",
              "Projdi moje nákupy konkrétní akcie.",
              "Jak se vyvíjí savings rate a investiční cash flow?",
              "Která data jsou neúplná a co je potřeba dosynchronizovat?",
            ].map((question) => (
              <div
                key={question}
                className="rounded-2xl border border-white/7 bg-white/[0.025] p-4 text-sm leading-6"
              >
                {question}
              </div>
            ))}
          </div>
        </SectionCard>
      </section>

      <div className="mt-4 rounded-3xl border border-[var(--warning)]/20 bg-[var(--warning)]/[0.04] p-5">
        <p className="text-sm font-semibold">Next AI phase</p>
        <p className="mt-2 max-w-4xl text-sm leading-6 text-[var(--muted)]">
          Tato verze neposílá finanční data automaticky ani do cloudového API.
          Volitelná analýza prostřednictvím lokální Ollama vyžaduje samostatné povolení a jednorázový souhlas. Používá právě
          tento omezený kontext místo přímého přístupu k broker credentials.
        </p>
      </div>
    </main>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-white/7 bg-white/[0.025] p-4">
      <p className="text-xs text-[var(--muted)]">{label}</p>
      <p className="mt-2 text-2xl font-semibold">{value}</p>
    </div>
  );
}
