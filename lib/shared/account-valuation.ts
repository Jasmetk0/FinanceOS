type ValuationRow = Record<string, unknown>;

/** Phantom totals contain only priced assets. An explicit complete valuation
 * with no unpriced token identities is required before using them as a total. */
export function hasCompleteAccountValuation(provider: string, raw: unknown): boolean {
  if (provider !== "phantom") return true;
  let value: unknown = raw;
  if (typeof value === "string") {
    try { value = JSON.parse(value); } catch { return false; }
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const evidence = value as ValuationRow;
  return evidence.valuationStatus === "complete" &&
    Array.isArray(evidence.unpricedMints) && evidence.unpricedMints.length === 0;
}
