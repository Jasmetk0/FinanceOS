import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { TransactionKind } from "../domain.ts";
import type { TransactionInput } from "./repository.ts";

export interface CashFlowImportRow {
  externalId?: string;
  occurredAt: string;
  amount: number;
  currency: string;
  description?: string;
  category?: string;
  sourceLabel?: string;
  kind?: string;
}

export interface CashFlowImportInput {
  importSource: string;
  legacyMatchAction?: unknown;
  defaultCurrency?: string;
  positiveKind?: string;
  negativeKind?: string;
  rows: CashFlowImportRow[];
}

interface ImportDependencies {
  db: DatabaseSync;
  ensureAccount: () => string;
  writeTransaction: (input: TransactionInput) => void;
  toCzk: (amount: number, currency: string, occurredAt: string) => Promise<number | null>;
}

interface PreparedRow {
  externalId: string;
  legacyExternalId: string;
  kind: TransactionKind;
  occurredAt: string;
  currency: string;
  amount: number;
  amountCzk: number | null;
  note: string | null;
  category: string | null;
  sourceLabel: string;
}

type StoredRow = Record<string, unknown>;

const ALLOWED_KINDS = new Set([
  "income", "expense", "gift", "deposit", "withdrawal",
  "interest", "fee", "transfer", "adjustment",
]);

export class CashFlowLegacySourceRequiredError extends Error {
  readonly code = "CASHFLOW_LEGACY_SOURCE_REQUIRED";
  readonly legacyMatches: number;

  constructor(legacyMatches: number) {
    super(
      "Nalezeno " + legacyMatches + " shodných pohybů ze staršího importu bez označení účtu. " +
      "Vyber, zda patří ke stejnému, nebo k jinému účtu. Zatím nebyl importován žádný řádek.",
    );
    this.name = "CashFlowLegacySourceRequiredError";
    this.legacyMatches = legacyMatches;
  }
}

function normalizeKind(value: unknown): TransactionKind | null {
  const kind = String(value || "").trim().toLowerCase();
  return ALLOWED_KINDS.has(kind) ? kind as TransactionKind : null;
}

function sourceKey(value: unknown): string {
  if (typeof value !== "string") {
    throw new Error("Vyplň stálý název účtu / zdroje importu.");
  }
  const normalized = value.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
  if (!normalized || normalized.length > 200) {
    throw new Error("Název účtu / zdroje importu musí mít 1 až 200 znaků.");
  }
  return normalized;
}

function optionalText(value: unknown): string | null {
  return typeof value === "string" ? value.trim() || null : null;
}

/** Preserve the old row fingerprint so an unchanged legacy CSV can be identified.
 * The bank/account namespace is applied separately, including for rows without IDs.
 */
function legacyBase(row: CashFlowImportRow): string {
  if (row.externalId?.trim()) return "external:" + row.externalId.trim();
  const payload = JSON.stringify({
    occurredAt: row.occurredAt,
    amount: row.amount,
    currency: row.currency,
    description: row.description || "",
    category: row.category || "",
    sourceLabel: row.sourceLabel || "",
  });
  return "hash:" + crypto.createHash("sha256").update(payload).digest("hex").slice(0, 32);
}

function importMetadata(raw: unknown): Record<string, unknown> | null {
  if (typeof raw !== "string") return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    const metadata = value as Record<string, unknown>;
    return metadata.imported === true && metadata.importType === "cashflow"
      ? metadata
      : null;
  } catch {
    return null;
  }
}

/** Compare the complete original CSV payload, not a merchant name or bank ID alone.
 * amount_czk is a derived FX result: adoption preserves it exactly as stored.
 */
function matchesLegacyRow(stored: StoredRow, row: PreparedRow, accountId: string): boolean {
  const metadata = importMetadata(stored.raw_json);
  return Boolean(
    metadata && metadata.importVersion === undefined && metadata.importSource === undefined &&
    stored.account_id === accountId &&
    stored.kind === row.kind && stored.occurred_at === row.occurredAt &&
    stored.currency === row.currency && stored.amount === row.amount &&
    stored.note === row.note && stored.category === row.category &&
    stored.source_label === row.sourceLabel &&
    (stored.flow_scope === "legacy" || stored.flow_scope === "not_applicable") &&
    stored.asset_id === null && stored.quantity === null && stored.price === null &&
    stored.fee === null && stored.counterparty_ref === null && stored.transfer_value_czk === null,
  );
}

function sameInput(left: PreparedRow, right: PreparedRow): boolean {
  return left.kind === right.kind && left.occurredAt === right.occurredAt &&
    left.currency === right.currency && left.amount === right.amount &&
    left.note === right.note && left.category === right.category &&
    left.sourceLabel === right.sourceLabel;
}

/** Prepare all asynchronous FX work before opening the synchronous SQLite boundary.
 * Source selection resolves ambiguous old imports without guessing account ownership.
 */
export async function importCashFlowRows(
  input: CashFlowImportInput,
  { db, ensureAccount, writeTransaction, toCzk }: ImportDependencies,
) {
  const importSource = sourceKey(input.importSource);
  const legacyMatchAction = input.legacyMatchAction;
  if (legacyMatchAction !== undefined && legacyMatchAction !== "adopt" && legacyMatchAction !== "keep") {
    throw new Error("Neplatná volba přiřazení staršího importu.");
  }
  if (!Array.isArray(input.rows)) throw new Error("Cash-flow rows must be an array.");
  if (input.rows.length === 0) throw new Error("No cash-flow rows were provided.");
  if (input.rows.length > 50_000) {
    throw new Error("A single cash-flow import is limited to 50,000 rows.");
  }

  const sourceHash = crypto.createHash("sha256").update(importSource).digest("hex").slice(0, 32);
  const prefix = "cashflow-import:source:" + sourceHash + ":";
  const defaultCurrency = optionalText(input.defaultCurrency)?.toUpperCase() || "CZK";
  const positiveKind = normalizeKind(input.positiveKind) || "income";
  const negativeKind = normalizeKind(input.negativeKind) || "expense";
  const ordinals = new Map<string, number>();
  const prepared = new Map<string, PreparedRow>();
  let skipped = 0;

  for (const row of input.rows) {
    if (!row || typeof row !== "object" || Array.isArray(row)) {
      skipped += 1;
      continue;
    }
    const amount = typeof row.amount === "number" || typeof row.amount === "string"
      ? Number(row.amount) : Number.NaN;
    const currency = optionalText(row.currency)?.toUpperCase() || defaultCurrency;
    const occurred = typeof row.occurredAt === "string" ? new Date(row.occurredAt) : new Date(Number.NaN);
    if (!Number.isFinite(amount) || amount === 0 || !currency || Number.isNaN(occurred.getTime())) {
      skipped += 1;
      continue;
    }
    const occurredAt = occurred.toISOString();
    const base = legacyBase({
      ...row, externalId: optionalText(row.externalId) ?? undefined, occurredAt, amount, currency,
    });
    const ordinal = ordinals.get(base) ?? 0;
    ordinals.set(base, ordinal + 1);
    const stableId = base.startsWith("external:") ? base : base + ":" + ordinal;
    const externalId = prefix + stableId;
    const next: PreparedRow = {
      externalId, legacyExternalId: "cashflow-import:" + stableId,
      kind: normalizeKind(row.kind) || (amount > 0 ? positiveKind : negativeKind),
      occurredAt, currency, amount, amountCzk: null,
      note: optionalText(row.description), category: optionalText(row.category),
      sourceLabel: optionalText(row.sourceLabel) || "CSV import",
    };
    const previous = prepared.get(externalId);
    if (previous) {
      if (!sameInput(previous, next)) {
        throw new Error(
          "CSV obsahuje různé pohyby se stejným externím ID. Zkontroluj sloupec External ID; žádný řádek nebyl importován.",
        );
      }
      skipped += 1;
      continue;
    }
    prepared.set(externalId, next);
  }

  const rows = [...prepared.values()];
  for (const row of rows) {
    row.amountCzk = await toCzk(row.amount, row.currency, row.occurredAt);
    if (row.amountCzk !== null && !Number.isFinite(row.amountCzk)) {
      throw new Error("Přepočet měny vrátil neplatnou částku; žádný řádek nebyl importován.");
    }
  }
  if (rows.length === 0) {
    return { imported: 0, skipped, totalRows: input.rows.length, legacyAdopted: 0, legacyConflicts: 0 };
  }

  db.exec("SAVEPOINT financeos_cashflow_import");
  try {
    const accountId = ensureAccount();
    const find = db.prepare("SELECT * FROM transactions WHERE provider = 'manual' AND external_id = ?");
    const plans = rows.map((row) => {
      const current = find.get(row.externalId);
      if (current) {
        const metadata = importMetadata(current.raw_json);
        if (!metadata || metadata.importVersion !== 2 || metadata.importSource !== importSource) {
          throw new Error("Uložený pohyb má nejednoznačný zdroj importu. Žádné pohyby nebyly změněny.");
        }
        return { row, current, legacy: undefined, matches: false };
      }
      const legacy = find.get(row.legacyExternalId);
      return {
        row, current: undefined, legacy,
        matches: Boolean(legacy && matchesLegacyRow(legacy, row, accountId)),
      };
    });
    const legacyMatches = plans.filter((plan) => plan.matches).length;
    if (legacyMatches > 0 && legacyMatchAction === undefined) {
      throw new CashFlowLegacySourceRequiredError(legacyMatches);
    }

    let legacyAdopted = 0;
    let legacyConflicts = 0;
    for (const { row, current, legacy, matches } of plans) {
      const priorMetadata = importMetadata(current?.raw_json ?? legacy?.raw_json);
      const metadata = {
        ...(current ? priorMetadata : undefined),
        imported: true, importType: "cashflow", importVersion: 2, importSource,
      };
      if (legacy && matches && legacyMatchAction === "adopt") {
        const result = db.prepare(`
          UPDATE transactions SET external_id = ?, raw_json = ?
          WHERE id = ? AND provider = 'manual' AND external_id = ?
        `).run(
          row.externalId,
          JSON.stringify({ ...priorMetadata, ...metadata, legacyExternalId: row.legacyExternalId }),
          String(legacy.id), row.legacyExternalId,
        );
        if (Number(result.changes) !== 1) throw new Error("Starší import se během přiřazení změnil.");
        legacyAdopted += 1;
        continue;
      }
      if (legacy) legacyConflicts += 1;
      const result: unknown = writeTransaction({
        provider: "manual", accountId, externalId: row.externalId, kind: row.kind,
        occurredAt: row.occurredAt, currency: row.currency, amount: row.amount,
        amountCzk: row.amountCzk, note: row.note, category: row.category,
        sourceLabel: row.sourceLabel, raw: metadata,
      });
      if (result && typeof (result as { then?: unknown }).then === "function") {
        throw new Error("Cash-flow transaction writer must be synchronous.");
      }
    }
    db.exec("RELEASE SAVEPOINT financeos_cashflow_import");
    return { imported: rows.length, skipped, totalRows: input.rows.length, legacyAdopted, legacyConflicts };
  } catch (error) {
    db.exec("ROLLBACK TO SAVEPOINT financeos_cashflow_import");
    db.exec("RELEASE SAVEPOINT financeos_cashflow_import");
    throw error;
  }
}
