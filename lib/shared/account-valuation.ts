import { hasCompleteMintosHistory } from "./mintos-statement-coverage.ts";

type ValuationRow = Record<string, unknown>;

/** Price coverage and complete capital history are separate evidence.
 * Phantom requires every token priced. Mintos may have a known manual current
 * total even when its imported investment history is only partial.
 */
export function hasCompleteAccountValuation(provider: string, raw: unknown): boolean {
  if (provider !== "phantom" && provider !== "mintos") return true;
  let value: unknown = raw;
  if (typeof value === "string") {
    try { value = JSON.parse(value); } catch { return false; }
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const evidence = value as ValuationRow;
  if (provider === "mintos") {
    if (evidence.historyCoverageVersion === 1) {
      return evidence.valuationStatus === "complete" &&
        (evidence.currentValueSource === "manual-total" ||
          (evidence.currentValueSource === "complete-statement" && hasCompleteMintosHistory(evidence)));
    }
    // Older balance-only and explicitly partial imports required a manual total.
    // Inferred full histories did not record whether an override covered total
    // or only wallet cash, so they cannot prove the current portfolio total.
    return evidence.imported === true && evidence.balanceMode === "manual-override" &&
      (evidence.importMode === "balance-only" || evidence.lifetimeComplete === false);
  }
  return evidence.valuationStatus === "complete" &&
    Array.isArray(evidence.unpricedMints) && evidence.unpricedMints.length === 0;
}
