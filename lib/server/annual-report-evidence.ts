import type {DatabaseSync} from "node:sqlite";
import {investownInvestedPrincipalDelta,investownReturnedPrincipalDelta} from "../investown-semantics.mjs";
export interface AnnualProviderReport {
  year: number;
  provider: string;
  dividendsCzk: number;
  interestCzk: number;
  incomeCzk: number;
  giftsCzk: number;
  salesCzk: number;
  purchasesCzk: number;
  feesCzk: number;
  withholdingTaxCzk: number;
  depositsCzk: number;
  withdrawalsCzk: number;
  principalInvestedCzk: number;
  principalReturnedCzk: number;
  offerReservedCzk: number;
  offerReleasedCzk: number;
  transactionCount: number;
  missingCzkCount: number;
}

export function readAnnualReports(db:DatabaseSync) {

  const rows = db
    .prepare(
      "SELECT provider, kind, occurred_at, amount_czk, quantity, category FROM transactions ORDER BY occurred_at ASC",
    )
    .all();

  const byKey = new Map<string, AnnualProviderReport>();

  for (const row of rows) {
    const occurredAt = String(row.occurred_at);
    const year = Number(occurredAt.slice(0, 4));
    if (!Number.isInteger(year) || year < 1900 || year > 9999) continue;

    const provider = String(row.provider);
    const key = year + ":" + provider;
    const report =
      byKey.get(key) ??
      {
        year,
        provider,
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
      };

    report.transactionCount += 1;

    if (typeof row.amount_czk !== "number" || !Number.isFinite(row.amount_czk)) {
      report.missingCzkCount += 1;
      byKey.set(key, report);
      continue;
    }

    const amount = row.amount_czk;
    const kind = String(row.kind);

    if (kind === "dividend") report.dividendsCzk += amount;
    if (kind === "interest") report.interestCzk += amount;
    if (kind === "income") report.incomeCzk += amount;
    if (kind === "gift") report.giftsCzk += amount;
    if (kind === "sell") report.salesCzk += Math.abs(amount);
    if (kind === "buy") report.purchasesCzk += Math.abs(amount);
    if (kind === "fee" && String(row.category || "") === "withholding_tax") {
      report.withholdingTaxCzk += -amount;
    } else if (kind === "fee") {
      report.feesCzk += provider === "investown" ? -amount : Math.abs(amount);
    }
    const signedP2P=provider==="investown"||provider==="mintos";
    if (kind === "deposit") report.depositsCzk += signedP2P?amount:Math.abs(amount);
    if (kind === "withdrawal") report.withdrawalsCzk += signedP2P?-amount:Math.abs(amount);

    const category=String(row.category??"");
    // Only explicit Investown statement principal events. A crypto transfer,
    // offer lock or unknown P2P movement is not principal investment/repayment.
    if(provider==="investown"&&kind==="transfer"){
      report.principalInvestedCzk+=investownInvestedPrincipalDelta({type:category,amount});
      report.principalReturnedCzk+=investownReturnedPrincipalDelta({type:category,amount});
      if(category==="Nabídka ke koupi")report.offerReservedCzk-=amount;
      if(category==="Vrácení nabídky")report.offerReleasedCzk+=amount;
    }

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
  };
}
