/** Explicit, non-persistent opt-ins for a local AI context download. */
export type AiContextOptions = { transactions: boolean; journal: boolean; providerDetails: boolean; cashFlowLabels: boolean };
export const defaultAiContextOptions: Readonly<AiContextOptions> = Object.freeze({
  transactions: false, journal: false, providerDetails: false, cashFlowLabels: false,
});

export function parseAiContextOptions(params: URLSearchParams): AiContextOptions {
  const options = {...defaultAiContextOptions};
  for (const key of ["transactions", "journal", "providerDetails", "cashFlowLabels"] as const) {
    const values = params.getAll(key);
    if (values.length > 1 || (values.length === 1 && values[0] !== "1" && values[0] !== "0")) {
      throw new Error("Invalid AI context selection.");
    }
    options[key] = values[0] === "1";
  }
  return options;
}

/** Never expose broker transaction IDs, notes, account labels or source text by
 * default when transaction analytics are selected. Null amounts stay null. */
export function projectAiTransaction(row: {
  provider: string; kind: string; occurredAt: string; currency: string;
  amount: number; amountCzk: number | null; quantity: number | null;
  price: number | null; fee: number | null; flowScope: string;
  transferValueCzk: number | null; symbol: string;
}) {
  return {
    provider: row.provider, kind: row.kind, occurredAt: row.occurredAt,
    currency: row.currency, amount: row.amount, amountCzk: row.amountCzk,
    quantity: row.quantity, price: row.price, fee: row.fee,
    flowScope: row.flowScope, transferValueCzk: row.transferValueCzk, symbol: row.symbol,
  };
}
