import Link from "next/link";
import { Pill, SectionCard } from "@/components/ui";
import { ManualTransactionForm } from "@/components/manual-transaction-form";
import { TransactionsTable } from "@/components/transactions-table";
import { getTransactionsPage } from "@/lib/server/analytics";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function TransactionsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const data = getTransactionsPage(await searchParams);
  const f = data.filters;
  const href = (page: number) => {
    const p = new URLSearchParams({ q: f.q, provider: f.provider, kind: f.kind,
      flow: f.flow, sort: f.sort, from: f.from, to: f.to, page: String(page) });
    return "/transactions?" + p.toString();
  };
  const n = (value: number) => value.toLocaleString("cs-CZ");
  const first = data.matched ? (data.page - 1) * 60 + 1 : 0;
  const last = first ? first + data.rows.length - 1 : 0;
  const activeFilters = [Boolean(f.q),f.provider!=="all",f.kind!=="all",f.flow!=="all",Boolean(f.from),Boolean(f.to)].filter(Boolean).length;

  return (
    <main className="mx-auto w-full max-w-[1500px] p-4 sm:p-6 lg:p-8">
      <Pill>Počet záznamů: {n(data.total)}</Pill>
      <div className="mt-3 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Transakce</h1>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-[var(--muted)] sm:text-base">
            Nákupy, prodeje, vklady, výběry, dividendy, úroky i ruční výplaty a dary.
          </p>
        </div>
        <ManualTransactionForm />
      </div>
      <div className="mt-7">
        <SectionCard title="Historie" subtitle="Vyhledávání v celé lokální databázi, bez omezení na poslední transakce.">
          <form action="/transactions" method="get" key={JSON.stringify(f)} aria-label="Filtry transakcí"
            className="mb-3 grid min-w-0 gap-3 rounded-xl border border-[var(--border)] p-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="flex flex-wrap items-center justify-between gap-2 sm:col-span-2 lg:col-span-4">
              <h3 className="text-sm font-semibold">Filtry transakcí</h3>
              <p data-active-transaction-filters className="min-w-0 text-xs text-[var(--muted)]">Aktivní filtry: {activeFilters}{f.sort!=="newest"?" · vlastní řazení":""}</p>
            </div>
            <label className="min-w-0 text-xs text-[var(--muted)] lg:col-span-2">Hledat
              <input name="q" aria-label="Hledat" defaultValue={f.q} maxLength={200} placeholder="Aktivum, účet, poznámka…"
                className="finance-field mt-1 w-full min-w-0 !min-h-10 text-sm" />
            </label>
            <label className="min-w-0 text-xs text-[var(--muted)]">Platforma
              <select name="provider" aria-label="Platforma" defaultValue={f.provider} className="finance-field mt-1 w-full min-w-0 !min-h-10 text-sm">
                <option value="all">Všechny platformy</option>
                {data.providers.map((item: string) => <option key={item} value={item}>{item}</option>)}
              </select>
            </label>
            <label className="min-w-0 text-xs text-[var(--muted)]">Typ transakce
              <select name="kind" aria-label="Typ transakce" defaultValue={f.kind} className="finance-field mt-1 w-full min-w-0 !min-h-10 text-sm">
                <option value="all">Všechny typy</option>
                {data.kinds.map((item: string) => <option key={item} value={item}>{item}</option>)}
              </select>
            </label>
            <label className="min-w-0 text-xs text-[var(--muted)]">Peněžní tok
              <select name="flow" aria-label="Peněžní tok" defaultValue={f.flow} className="finance-field mt-1 w-full min-w-0 !min-h-10 text-sm">
                <option value="all">Všechny toky</option>
                <option value="own_capital">Vklady / výběry</option>
                <option value="rewards">Externí odměny</option>
                <option value="internal">Interní přesuny</option>
                <option value="unresolved">Nevyřešené toky</option>
              </select>
            </label>
            <label className="min-w-0 text-xs text-[var(--muted)]">Datum od
              <input type="date" name="from" aria-label="Datum od" aria-describedby="transaction-date-help" defaultValue={f.from} className="finance-field mt-1 w-full min-w-0 !min-h-10 text-sm" />
            </label>
            <label className="min-w-0 text-xs text-[var(--muted)]">Datum do
              <input type="date" name="to" aria-label="Datum do" aria-describedby="transaction-date-help" defaultValue={f.to} className="finance-field mt-1 w-full min-w-0 !min-h-10 text-sm" />
            </label>
            <label className="min-w-0 text-xs text-[var(--muted)]">Řazení
              <select name="sort" aria-label="Řazení" defaultValue={f.sort} className="finance-field mt-1 w-full min-w-0 !min-h-10 text-sm">
                <option value="newest">Nejnovější nahoře</option>
                <option value="oldest">Nejstarší nahoře</option>
                <option value="czk-desc">Známá CZK částka ↓</option>
                <option value="czk-asc">Známá CZK částka ↑</option>
              </select>
            </label>
            <p id="transaction-date-help" className="text-xs leading-5 text-[var(--muted)] sm:col-span-2 lg:col-span-4">Období zahrnuje oba zadané dny podle kalendářního data v evidenci transakcí. Prázdné pole neomezuje danou hranici.</p>
            <div className="flex flex-wrap gap-2 sm:col-span-2 lg:col-span-4">
              <button type="submit" className="finance-action finance-action-primary !min-h-10">Použít filtry</button>
              <Link href="/transactions" prefetch={false} className="finance-action">Vymazat filtry</Link>
            </div>
          </form>
          <p role="status" className="mb-2 text-xs text-[var(--muted)]">
            Zobrazeno {n(first)}–{n(last)} z {n(data.matched)} vybraných transakcí · celkem {n(data.total)}
          </p>
          {(data.missingFx > 0 || data.unresolved > 0) && (
            <p className="mb-2 text-xs text-[var(--warning)]">
              Ve výběru: {n(data.missingFx)} bez CZK přepočtu · {n(data.unresolved)} nezařazených toků
            </p>
          )}
          <TransactionsTable transactions={data.rows} serverPage />
          <nav aria-label="Stránky transakcí" className="mt-4 flex flex-wrap items-center justify-center gap-2">
            {data.page > 1 ? <Link className="finance-action" prefetch={false} href={href(1)}>První</Link> : null}
            {data.page > 1 ? <Link className="finance-action" prefetch={false} href={href(data.page - 1)}>Předchozí</Link> : null}
            <span className="px-2 text-sm text-[var(--muted)]">Strana {n(data.page)} / {n(data.pages)}</span>
            {data.page < data.pages ? <Link className="finance-action" prefetch={false} href={href(data.page + 1)}>Další</Link> : null}
            {data.page < data.pages ? <Link className="finance-action" prefetch={false} href={href(data.pages)}>Poslední</Link> : null}
          </nav>
        </SectionCard>
      </div>
    </main>
  );
}
