/** Full-ledger queries; all user input is bound, never interpolated into SQL. */
export const TRANSACTION_PAGE_SIZE = 60;
const FROM = `FROM transactions t
  JOIN accounts ac ON ac.id = t.account_id
  LEFT JOIN assets a ON a.id = t.asset_id`;
const SELECT = `SELECT
        t.id,
        t.provider,
        t.external_id,
        t.kind,
        t.occurred_at,
        t.currency,
        t.amount,
        t.amount_czk,
        t.quantity,
        t.price,
        t.fee,
        t.note,
        t.category,
        t.source_label,
        t.flow_scope,
        t.transfer_value_czk,
        ac.name AS account_name,
        COALESCE(a.symbol, '') AS symbol,
        COALESCE(a.name, '') AS asset_name`;
const ORDER = {
  newest: "t.occurred_at DESC, t.id ASC",
  oldest: "t.occurred_at ASC, t.id ASC",
  "czk-desc": "t.amount_czk IS NULL ASC, ABS(t.amount_czk) DESC, t.occurred_at DESC, t.id ASC",
  "czk-asc": "t.amount_czk IS NULL ASC, ABS(t.amount_czk) ASC, t.occurred_at DESC, t.id ASC",
};
const FLOWS = {
  own_capital: "t.flow_scope = 'external' AND t.kind IN ('deposit', 'withdrawal')",
  rewards: "t.category = 'card_cashback'",
  internal: "t.flow_scope = 'internal'",
  unresolved: "t.flow_scope = 'unclassified'",
};
const registered = new WeakSet();

function scalar(raw, key, max = 120) {
  const value = raw[key];
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function date(raw, key) {
  const value = scalar(raw, key, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return "";
  const d = new Date(value + "T00:00:00Z");
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === value ? value : "";
}

export function normalizeTransactionQuery(raw) {
  const requestedPage = Number(scalar(raw, "page"));
  const flow = scalar(raw, "flow");
  const sort = scalar(raw, "sort");
  return {
    q: scalar(raw, "q", 200),
    provider: scalar(raw, "provider") || "all",
    kind: scalar(raw, "kind") || "all",
    flow: Object.hasOwn(FLOWS, flow) ? flow : "all",
    sort: Object.hasOwn(ORDER, sort) ? sort : "newest",
    from: date(raw, "from"),
    to: date(raw, "to"),
    page: Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1,
  };
}

export function readTransactionPage(db, raw) {
  const filters = normalizeTransactionQuery(raw);
  if (!registered.has(db)) {
    // SQLite LOWER only handles ASCII; preserve existing Czech case-insensitive search.
    db.function("financeos_ledger_lower", { deterministic: true }, value =>
      String(value ?? "").toLocaleLowerCase("cs-CZ"));
    registered.add(db);
  }

  const conditions = [];
  const params = [];
  if (filters.provider !== "all") { conditions.push("t.provider = ?"); params.push(filters.provider); }
  if (filters.kind !== "all") { conditions.push("t.kind = ?"); params.push(filters.kind); }
  if (filters.flow !== "all") conditions.push("(" + FLOWS[filters.flow] + ")");
  if (filters.from) { conditions.push("substr(t.occurred_at, 1, 10) >= ?"); params.push(filters.from); }
  if (filters.to) { conditions.push("substr(t.occurred_at, 1, 10) <= ?"); params.push(filters.to); }
  if (filters.q) {
    const columns = ["a.symbol", "a.name", "ac.name", "t.provider", "t.kind", "t.note", "t.category", "t.source_label"];
    conditions.push("(" + columns.map(c => "instr(financeos_ledger_lower(" + c + "), ?) > 0").join(" OR ") + ")");
    params.push(...columns.map(() => filters.q.toLocaleLowerCase("cs-CZ")));
  }
  const where = conditions.length ? " WHERE " + conditions.join(" AND ") : "";

  // A read savepoint keeps counts and page rows consistent even if another
  // FinanceOS process commits a sync between statements.
  db.exec("SAVEPOINT financeos_ledger_read;");
  try {
    const counts = db.prepare(`SELECT COUNT(*) AS n,
      COALESCE(SUM(t.amount_czk IS NULL), 0) AS missing_fx,
      COALESCE(SUM(t.flow_scope = 'unclassified'), 0) AS unresolved
      ` + FROM + where).get(...params);
    const matched = Number(counts.n);
    // With no predicates, the aggregate already counted the full joined
    // ledger. Sorting and pagination do not change that scope. Reuse it
    // rather than scanning the same joined rows again.
    const total = conditions.length === 0 ? matched : Number(db.prepare("SELECT COUNT(*) AS n " + FROM).get().n);
    const pages = Math.max(1, Math.ceil(matched / TRANSACTION_PAGE_SIZE));
    const page = Math.min(filters.page, pages);
    const rows = db.prepare(SELECT + " " + FROM + where + " ORDER BY " +
      ORDER[filters.sort] + " LIMIT ? OFFSET ?").all(...params, TRANSACTION_PAGE_SIZE, (page - 1) * TRANSACTION_PAGE_SIZE);
    const providers = db.prepare("SELECT DISTINCT t.provider AS v " + FROM + " ORDER BY v").all().map(row => String(row.v));
    const kinds = db.prepare("SELECT DISTINCT t.kind AS v " + FROM + " ORDER BY v").all().map(row => String(row.v));
    const result = { filters: { ...filters, page }, page, pages, total, matched, rows, providers, kinds,
      missingFx: Number(counts.missing_fx), unresolved: Number(counts.unresolved) };
    db.exec("RELEASE SAVEPOINT financeos_ledger_read;");
    return result;
  } catch (error) {
    db.exec("ROLLBACK TO SAVEPOINT financeos_ledger_read;");
    db.exec("RELEASE SAVEPOINT financeos_ledger_read;");
    throw error;
  }
}
