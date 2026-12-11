import type { DatabaseSync } from "node:sqlite";
import { hasCompleteMintosHistory } from "../shared/mintos-statement-coverage.ts";

/** Old native imports inferred lifetime coverage solely from zero opening cash.
 * Retain all balances, positions, ledger rows and raw statement details. Downgrade
 * only the unsupported evidence claims; a new confirmed import can replace them.
 */
export function repairLegacyMintosHistoryEvidence(db: DatabaseSync) {
  const accounts = db.prepare("SELECT id, raw_json FROM accounts WHERE provider = 'mintos'").all();
  const repairs: Array<{ id: string; raw: Record<string, unknown> }> = [];
  for (const account of accounts) {
    let raw: unknown;
    try { raw = JSON.parse(String(account.raw_json)); } catch { continue; }
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    const evidence = raw as Record<string, unknown>;
    if (evidence.imported !== true || evidence.lifetimeComplete !== true ||
        !["mintos-native-cs", "mapped"].includes(String(evidence.importMode)) ||
        hasCompleteMintosHistory(evidence)) continue;
    repairs.push({
      id: String(account.id),
      raw: {
        ...evidence, lifetimeComplete: false, legacyLifetimeComplete: true,
        historyCoverageVersion: 1, historyCoverage: "partial",
        historyCoverageReason: "legacy-unconfirmed-history",
        valuationStatus: "partial", currentValueSource: "legacy-unconfirmed",
      },
    });
  }
  if (!repairs.length) return;
  db.exec("SAVEPOINT financeos_mintos_history_evidence");
  try {
    const updateAccount = db.prepare(`
      UPDATE accounts SET raw_json = ?,
        realized_pnl_status = CASE WHEN realized_pnl_status = 'available' THEN 'partial' ELSE realized_pnl_status END,
        reconciliation_status = CASE WHEN reconciliation_status = 'reconciled' THEN 'unknown' ELSE reconciliation_status END
      WHERE id = ? AND provider = 'mintos'
    `);
    const updateSnapshots = db.prepare(`
      UPDATE snapshots SET quality = 'partial'
      WHERE account_id = ? AND source = 'provider' AND quality = 'verified'
    `);
    for (const repair of repairs) {
      updateAccount.run(JSON.stringify(repair.raw), repair.id);
      updateSnapshots.run(repair.id);
    }
    db.exec("RELEASE SAVEPOINT financeos_mintos_history_evidence");
  } catch (error) {
    db.exec("ROLLBACK TO SAVEPOINT financeos_mintos_history_evidence");
    db.exec("RELEASE SAVEPOINT financeos_mintos_history_evidence");
    throw error;
  }
}
