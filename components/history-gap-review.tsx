import Link from "next/link";
import { getDb } from "@/lib/server/db";
import { readHistoryGapReview } from "@/lib/server/history-gap-review";

const guidance = {
  deposit: ["Příchozí platby Trading 212", "Spusť synchronizaci Trading 212. FinanceOS postupně dohledává starší výpisy. Dokud platbu nepotvrdí výpis, může jít i o vratku nebo odměnu."],
  distribution: ["Výplaty z investic", "Zkontroluj typ výplaty, měnu a částku ve výpisu brokera. Vrácení kapitálu může mít jiný význam než dividenda."],
  order: ["Změny počtu kusů", "U štěpení musí souhlasit odepsané i připsané kusy a hodnota obou stran. U připsání akcií je potřeba doložit i hotovostní dopad."],
  wallet: ["Převody na Krakenu", "Zkontroluj i historii druhé peněženky. U převodů mezi vlastními účty je potřeba doložit protistranu a hodnotu převodu. Orientační hodnoty podle závěrečné ceny dne v UTC se do zisku ani vkladů nezapočítávají."],
  transfer: ["Převody mezi účty", "Ověř druhou stranu převodu a jeho hodnotu k datu převodu."],
  other: ["Ostatní pohyby", "Zkontroluj zařazení pohybu, jeho měnu a historický kurz vůči koruně."],
};
function day(value: string | null) {
  if(!value)return "Datum chybí";
  const [year,month,date]=value.split("-");
  return Number(date)+". "+Number(month)+". "+year;
}
const crown = new Intl.NumberFormat("cs-CZ",{maximumFractionDigits:2, minimumFractionDigits:2});
const feeUnits = new Intl.NumberFormat("cs-CZ",{maximumFractionDigits:12});
const units = new Intl.NumberFormat("cs-CZ",{maximumFractionDigits:12, signDisplay:"exceptZero"});

export function HistoryGapReview() {
  const review=readHistoryGapReview(getDb());
  const resolved=review.payouts+review.grants+review.splits;
  if(!review.total && !resolved)return null;

  return (
    <details data-history-review className="mt-4 rounded-2xl border border-[var(--border)] p-4 text-sm">
      <summary className="cursor-pointer font-semibold">
        {review.total ? "Pohyby ke kontrole ("+review.total+")" : "Ověřené události Trading 212"}
        {review.first && <span className="ml-2 text-xs font-normal text-[var(--muted)]">od {day(review.first)}</span>}
      </summary>
      {resolved>0 && <p className="mt-3 text-xs leading-5">
        Podle záznamů Trading 212 se podařilo ověřit výplaty z investic ({review.payouts}), připsání kusů ({review.grants}) a štěpení ({review.splits}).
        {" "}Tyto události nemění čisté vklady. Daňové zařazení výplat může dál vyžadovat kontrolu.
      </p>}
      {review.groups.map(group=>(
        <section key={group.issue} data-history-gap={group.issue} className="mt-4 border-t border-[var(--border)] pt-3">
          <h3 className="font-semibold">{guidance[group.issue][0]} ({group.count})</h3>
          <p className="mt-1 text-xs text-[var(--muted)]">
            {day(group.first)}{group.last!==group.first && " – "+day(group.last)}
            {group.missingCzk<group.count && " · Součet známých částek bez znaménka "+crown.format(group.knownCzk)+" Kč"}
            {group.missingCzk>0 && " · Bez doložené hodnoty v Kč ("+group.missingCzk+")"}
          </p>
          <p className="mt-2 max-w-4xl text-xs leading-5">{guidance[group.issue][1]}</p>
          <ul className="mt-2 max-h-60 overflow-y-auto tabular-nums">
            {group.items.map((row,index)=>(
              <li key={index} className="grid gap-1 border-t border-[var(--border)] py-2 text-xs sm:grid-cols-[7rem_1fr_auto] sm:gap-3">
                <span>{day(row.day)}</span>
                <span className="min-w-0 break-words">{row.account} {row.symbol}
                  <span className="block text-[var(--muted)]">{row.accountGap && row.portfolioGap ? "Ovlivňuje účet i portfolio" : row.accountGap ? "Ovlivňuje účet" : "Ovlivňuje portfolio"}</span>
                </span>
                <span className="sm:text-right">{row.amount===null ? "Částka nedoložena" : units.format(row.amount)+" "+row.currency}
                  {row.currency!=="CZK" && <span className="block text-[var(--muted)]">
                    {row.czk===null ? "Doložená hodnota v Kč chybí" : (group.issue==="wallet" ? "Účetní hodnota " : "")+crown.format(row.czk)+" Kč"}
                  </span>}
                  {row.closeEstimateCzk!==null && <span className="block">Odhad podle závěru dne {crown.format(row.closeEstimateCzk)} Kč</span>}
                  {row.fee!==null && row.fee>0 && <span className="block text-[var(--muted)]">
                    Poplatek {feeUnits.format(row.fee)} {row.currency}
                    {row.feeEstimateCzk!==null && " (asi "+crown.format(row.feeEstimateCzk)+" Kč)"}
                  </span>}
                  {row.balanceChange!==null && row.balanceChange!==row.amount && <span className="block">
                    Změna zůstatku {units.format(row.balanceChange)} {row.currency}
                  </span>}
                </span>
              </li>
            ))}
          </ul>
          {group.count>group.items.length && <p className="mt-1 text-xs">Zobrazeno prvních {group.items.length} z {group.count} pohybů.</p>}
        </section>
      ))}
      {review.total>0 && <Link href="/connections" className="mt-3 inline-block font-medium underline underline-offset-4">Přejít k synchronizaci účtů</Link>}
    </details>
  );
}
