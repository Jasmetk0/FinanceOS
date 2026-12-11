import type {DatabaseSync} from "node:sqlite";

type CoarseRow = Record<string, unknown>;
function textField(raw: CoarseRow, fields: readonly string[]): string | null {
  for (const field of fields) {
    const value = raw[field];
    if (typeof value === "string" && value) return value;
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
  }
  return null;
}
function amountField(raw: CoarseRow): number | null {
  for (const field of ["amount", "amountInAccountCurrency", "value"]) {
    const value = raw[field];
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (typeof value === "string" && value.trim() && Number.isFinite(Number(value))) return Number(value);
  }
  return null;
}

/** Recover only rows identifiable as the old coarse-feed inference. Raw
 * provider evidence, amounts, dates and user/source metadata remain intact. */
function restoreLegacyCoarseConversions(db: DatabaseSync) {
  const rows = db.prepare(`
    SELECT id, external_id, occurred_at, amount, currency, raw_json
    FROM transactions
    WHERE provider = 'trading212' AND kind = 'transfer'
      AND flow_scope = 'internal' AND category = 'currency_conversion'
      AND counterparty_ref = 'fx:' || occurred_at
      AND external_id LIKE 'cash:%'
      AND COALESCE(raw_json, '') NOT LIKE '%financeOsCardExport%'
  `).all();
  const restore = db.prepare(`
    UPDATE transactions SET kind = ?, flow_scope = ?, category = ?, counterparty_ref = NULL
    WHERE id = ?
  `);
  for (const row of rows) {
    let parsed: unknown;
    try { parsed = JSON.parse(String(row.raw_json)); } catch { continue; }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) continue;
    const raw = parsed as CoarseRow;
    const type = textField(raw, ["type", "transactionType"])?.trim().toUpperCase();
    const kind = type === "DEPOSIT" ? "deposit" :
      type === "WITHDRAW" || type === "WITHDRAWAL" ? "withdrawal" : null;
    const identity = textField(raw, ["id", "reference", "referenceId", "transactionId"]);
    const occurred = textField(raw, ["dateTime", "date", "createdAt", "timestamp"]);
    const currency = textField(raw, ["currency", "currencyCode"]);
    const amount = amountField(raw);
    if (!kind || identity === null || row.external_id !== "cash:" + identity ||
        occurred !== row.occurred_at || occurred === null || !Number.isFinite(Date.parse(occurred)) ||
        currency === null || currency.toUpperCase() !== row.currency ||
        amount === null || amount !== row.amount) continue;
    restore.run(kind, kind === "deposit" ? "unclassified" : "external",
      kind === "deposit" ? "cash_in_unclassified" : "cash_out_external", row.id);
  }
}

/** Coarse history has no conversion identifier. Infer only a unique opposite-
 * currency pair, and never extend that evidence to other rows at its timestamp. */
export function repairTrading212CurrencyConversions(db: DatabaseSync) {
  db.exec("SAVEPOINT trading212_currency_conversion_repair");
  try {
    restoreLegacyCoarseConversions(db);
    const rows = db.prepare(`
      SELECT a.id AS deposit_id, b.id AS withdrawal_id, a.occurred_at,
             a.amount_czk AS deposit_czk, b.amount_czk AS withdrawal_czk
      FROM transactions a
      JOIN transactions b
        ON b.provider = a.provider
       AND b.account_id = a.account_id
       AND b.occurred_at = a.occurred_at
      WHERE a.provider = 'trading212'
        AND a.kind = 'deposit'
        AND b.kind = 'withdrawal'
        AND UPPER(a.currency) != UPPER(b.currency)
        AND a.amount_czk IS NOT NULL
        AND b.amount_czk IS NOT NULL
        AND COALESCE(a.raw_json, '') NOT LIKE '%financeOsCardExport%'
        AND COALESCE(b.raw_json, '') NOT LIKE '%financeOsCardExport%'
    `).all();

    const candidates = rows.filter(row => {
      // The provider event kind supplies direction; legacy feeds may store
      // withdrawals as positive magnitudes. Retain that compatibility.
      const deposit = Math.abs(Number(row.deposit_czk));
      const withdrawal = Math.abs(Number(row.withdrawal_czk));
      if (!Number.isFinite(deposit) || !Number.isFinite(withdrawal) ||
          deposit === 0 || withdrawal === 0) return false;
      const tolerance = Math.max(5, Math.max(deposit, withdrawal) * 0.02);
      return Math.abs(deposit - withdrawal) <= tolerance;
    });
    const matches = new Map<string, number>();
    for (const row of candidates) {
      for (const id of [String(row.deposit_id), String(row.withdrawal_id)]) {
        matches.set(id, (matches.get(id) ?? 0) + 1);
      }
    }

    const mark = db.prepare(`
      UPDATE transactions
      SET kind = 'transfer', flow_scope = 'internal',
          category = 'currency_conversion', counterparty_ref = ?
      WHERE id IN (?, ?)
        AND provider = 'trading212'
        AND kind IN ('deposit', 'withdrawal')
        AND COALESCE(raw_json, '') NOT LIKE '%financeOsCardExport%'
    `);
    for (const row of candidates) {
      const depositId = String(row.deposit_id);
      const withdrawalId = String(row.withdrawal_id);
      if (matches.get(depositId) !== 1 || matches.get(withdrawalId) !== 1) continue;
      mark.run("fx:" + String(row.occurred_at), depositId, withdrawalId);
    }
    db.exec("RELEASE trading212_currency_conversion_repair");
  } catch (error) {
    db.exec("ROLLBACK TO trading212_currency_conversion_repair");
    db.exec("RELEASE trading212_currency_conversion_repair");
    throw error;
  }
}
