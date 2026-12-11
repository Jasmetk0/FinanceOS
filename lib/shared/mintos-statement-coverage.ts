export type MintosHistoryCoverage = "complete-from-inception" | "partial";
export type MintosCoverageReason =
  | "confirmation-required" | "native-required" | "opening-cash-unknown"
  | "unsupported-types" | "unidentified-principal" | "opening-principal-unknown"
  | "balance-only" | "legacy-unconfirmed-history";

interface StatementMovement {
  kind: string;
  amount: number;
  principalDelta: number;
  isin: string;
}

/** Wallet cash continuity cannot establish opening invested principal.
 * The explicit account-inception declaration is necessary, then the ledger must
 * still be internally compatible with starting every represented investment at 0.
 * A promotion-funded account is valid; a first deposit is not required as proof.
 */
export function assessMintosStatementCoverage(input: {
  native: boolean;
  historyCoverage: unknown;
  continuityOk: boolean;
  openingCash: number | null;
  unknownTypes: readonly string[];
  rows: readonly StatementMovement[];
}): { lifetimeComplete: boolean; historyCoverage: MintosHistoryCoverage; historyCoverageReason: MintosCoverageReason | null } {
  const partial = (historyCoverageReason: MintosCoverageReason) => ({
    lifetimeComplete: false, historyCoverage: "partial" as const, historyCoverageReason,
  });
  if (!input.rows.length) return partial("balance-only");
  if (!input.native) return partial("native-required");
  if (input.historyCoverage !== "complete-from-inception") return partial("confirmation-required");
  if (!input.continuityOk || input.openingCash === null ||
      !Number.isFinite(input.openingCash) || Math.abs(input.openingCash) > 1e-8) {
    return partial("opening-cash-unknown");
  }
  if (input.unknownTypes.length) return partial("unsupported-types");
  const principals = new Map<string, number>();
  const funded = new Set<string>();
  for (const row of input.rows) {
    if (row.principalDelta !== 0) {
      if (!row.isin) return partial("unidentified-principal");
      const next = (principals.get(row.isin) ?? 0) + row.principalDelta;
      if (!Number.isFinite(next) || next < -1e-7) return partial("opening-principal-unknown");
      principals.set(row.isin, Math.abs(next) <= 1e-8 ? 0 : next);
      if (row.principalDelta > 0) funded.add(row.isin);
    }
    if (row.kind === "interest" && row.amount !== 0 &&
        (row.isin ? !funded.has(row.isin) : funded.size === 0)) {
      return partial("opening-principal-unknown");
    }
  }
  return { lifetimeComplete: true, historyCoverage: "complete-from-inception", historyCoverageReason: null };
}

export function hasCompleteMintosHistory(raw: unknown): boolean {
  let value = raw;
  if (typeof value === "string") {
    try { value = JSON.parse(value); } catch { return false; }
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const evidence = value as Record<string, unknown>;
  return evidence.historyCoverageVersion === 1 &&
    evidence.historyCoverage === "complete-from-inception" && evidence.lifetimeComplete === true;
}
