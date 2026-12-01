import type { DatabaseSync } from "node:sqlite";

/** Lightweight inventory only; never build a financial export to render a page. */
export function readAiContextPreview(db: DatabaseSync) {
  const row = db.prepare(`
    SELECT
      (SELECT COUNT(*) FROM accounts WHERE total_value_czk != 0 OR provider != 'manual') AS accounts,
      (SELECT COUNT(*) FROM holdings h JOIN assets a ON a.id=h.asset_id JOIN accounts ac ON ac.id=h.account_id) AS holdings,
      (SELECT COUNT(*) FROM snapshots) AS snapshots
  `).get();
  return { accounts: Number(row?.accounts ?? 0), holdings: Number(row?.holdings ?? 0), snapshots: Number(row?.snapshots ?? 0) };
}
