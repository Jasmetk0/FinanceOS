import type {DatabaseSync} from "node:sqlite";
import {hasCompleteAccountValuation} from "../shared/account-valuation.ts";

/** Preserve the completeness of the captured provider value with the value. */
export function recordCurrentAccountSnapshot(
  db: DatabaseSync, accountId: string, capturedAt = new Date().toISOString(),
) {
  const account = db.prepare(`
    SELECT provider, raw_json, total_value_czk, cash_value_czk, invested_value_czk
    FROM accounts WHERE id = ?
  `).get(accountId);
  if (!account) return;
  const complete = hasCompleteAccountValuation(String(account.provider), account.raw_json);
  db.prepare(`
    INSERT INTO snapshots(
      account_id, recorded_at, total_value_czk, cash_value_czk,
      invested_value_czk, source, quality, raw_json
    )
    VALUES(?, ?, ?, ?, ?, 'provider', ?, ?)
    ON CONFLICT(account_id, recorded_at) DO UPDATE SET
      total_value_czk = excluded.total_value_czk,
      cash_value_czk = excluded.cash_value_czk,
      invested_value_czk = excluded.invested_value_czk,
      source = 'provider',
      quality = excluded.quality,
      raw_json = excluded.raw_json
  `).run(
    accountId, capturedAt.slice(0, 10),
    Number(account.total_value_czk), Number(account.cash_value_czk),
    Number(account.invested_value_czk), complete ? "verified" : "partial",
    JSON.stringify({
      source: "provider-current", capturedAt,
      valuationStatus: complete ? "complete" : "partial",
    }),
  );
}

/** Older Phantom snapshots discarded pricing coverage. Retain their values as
 * estimates instead of assuming historical tokens were all priced. */
export function repairLegacyPhantomSnapshotQuality(db: DatabaseSync) {
  db.exec(`
    UPDATE snapshots SET quality = 'partial'
    WHERE source = 'provider' AND quality = 'verified'
      AND account_id IN (SELECT id FROM accounts WHERE provider = 'phantom')
      AND CASE WHEN json_valid(raw_json)
        THEN json_extract(raw_json, '$.valuationStatus') ELSE NULL END IS NOT 'complete'
  `);
}
