import {investownInvestedPrincipalDelta,investownReturnedPrincipalDelta} from "../investown-semantics.mjs";
export interface LedgerReportTotals {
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

export function emptyLedgerReportTotals():LedgerReportTotals {
 return {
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
}
export function accumulateLedgerReportRow(report:LedgerReportTotals,row:{provider:unknown;kind:unknown;amount_czk:unknown;category:unknown}){
    report.transactionCount += 1;

    if (typeof row.amount_czk !== "number" || !Number.isFinite(row.amount_czk)) {
      report.missingCzkCount += 1;
      return;
    }

    const amount = row.amount_czk;
    const provider=String(row.provider);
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
      report.feesCzk += provider === "investown" || provider === "mintos" ? -amount : Math.abs(amount);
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

}
export function summarizeLedgerReportRows(rows:readonly {provider:unknown;kind:unknown;amount_czk:unknown;category:unknown}[]){
 const result=emptyLedgerReportTotals();
 for(const row of rows)accumulateLedgerReportRow(result,row);
 return result;
}
