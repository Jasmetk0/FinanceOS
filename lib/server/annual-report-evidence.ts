import type {DatabaseSync} from "node:sqlite";
import {recordedReportDay} from "../shared/recorded-report-day.ts";
import {accumulateLedgerReportRow,emptyLedgerReportTotals,type LedgerReportTotals} from "../shared/ledger-report-totals.ts";
export interface AnnualProviderReport extends LedgerReportTotals { year:number; provider:string; }

export function readAnnualReports(db:DatabaseSync) {

  // Consume the same ordered SQLite result incrementally instead of retaining
  // every transaction object in JS until aggregation finishes.
  const rows = db
    .prepare(
      "SELECT provider, kind, occurred_at, amount_czk, quantity, category FROM transactions ORDER BY occurred_at ASC",
    )
    .iterate();

  const byKey = new Map<string, AnnualProviderReport>();
  const unassignedDates=new Map<string,number>();

  for (const row of rows) {
    const provider = String(row.provider);
    const day=recordedReportDay(row.occurred_at);
    if(day===null){
      unassignedDates.set(provider,(unassignedDates.get(provider)??0)+1);
      continue;
    }
    const year=Number(day.slice(0,4));
    const key = year + ":" + provider;
    const report =
      byKey.get(key) ??
      {
        year,
        provider,
        ...emptyLedgerReportTotals(),
      };

    accumulateLedgerReportRow(report,{provider:row.provider,kind:row.kind,amount_czk:row.amount_czk,category:row.category});
    byKey.set(key, report);
  }

  const reports = [...byKey.values()].sort(
    (a, b) => b.year - a.year || a.provider.localeCompare(b.provider),
  );

  const years = [...new Set(reports.map((item) => item.year))].sort(
    (a, b) => b - a,
  );

  const totalsByYear = years.map((year) => {
    const items = reports.filter((item) => item.year === year);
    return items.reduce(
      (acc, item) => {
        acc.dividendsCzk += item.dividendsCzk;
        acc.interestCzk += item.interestCzk;
        acc.incomeCzk += item.incomeCzk;
        acc.giftsCzk += item.giftsCzk;
        acc.salesCzk += item.salesCzk;
        acc.purchasesCzk += item.purchasesCzk;
        acc.feesCzk += item.feesCzk;
        acc.withholdingTaxCzk += item.withholdingTaxCzk;
        acc.depositsCzk += item.depositsCzk;
        acc.withdrawalsCzk += item.withdrawalsCzk;
        acc.principalInvestedCzk += item.principalInvestedCzk;
        acc.principalReturnedCzk += item.principalReturnedCzk;
        acc.offerReservedCzk += item.offerReservedCzk;
        acc.offerReleasedCzk += item.offerReleasedCzk;
        acc.transactionCount += item.transactionCount;
        acc.missingCzkCount += item.missingCzkCount;
        return acc;
      },
      {
        year,
        dividendsCzk: 0,
        interestCzk: 0,
        incomeCzk: 0,
        giftsCzk: 0,
        salesCzk: 0,
        purchasesCzk: 0,
        feesCzk: 0,
        withholdingTaxCzk: 0,
        depositsCzk: 0,
        withdrawalsCzk: 0,
        principalInvestedCzk: 0,
        principalReturnedCzk: 0,
        offerReservedCzk: 0,
        offerReleasedCzk: 0,
        transactionCount: 0,
        missingCzkCount: 0,
      },
    );
  });

  return {
    years,
    reports,
    totalsByYear,
    unassignedDateCount:[...unassignedDates.values()].reduce((sum,count)=>sum+count,0),
    unassignedDatesByProvider:[...unassignedDates].map(([provider,count])=>({provider,count})).sort((a,b)=>a.provider.localeCompare(b.provider)),
  };
}
