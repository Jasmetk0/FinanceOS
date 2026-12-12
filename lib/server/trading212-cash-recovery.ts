import type { DatabaseSync } from "node:sqlite";

const DAY = 86_400_000;
const FLOOR = "2015-01-01T00:00:00.000Z";
type Window = { timeFrom: string; timeTo: string };
type Check = Window & { at: string };

function parsedChecks(raw: string | null, now: number): Check[] {
  try {
    const rows: unknown = JSON.parse(raw || "[]");
    if (!Array.isArray(rows)) return [];
    return rows.filter((entry): entry is Check => {
      if (!entry || typeof entry !== "object") return false;
      const { timeFrom, timeTo, at } = entry;
      return [timeFrom,timeTo,at].every(x => typeof x === "string" && Number.isFinite(Date.parse(x))) &&
        timeFrom < timeTo && Date.parse(at) <= now && Date.parse(at) > now - 7 * DAY;
    });
  } catch { return []; }
}

// Checkpoints describe successfully processed statements, never just requests.
// Keep the exact interval: a later deposit in the same month is new evidence.
export function completedCashCheck(raw: string | null, window: Window, at: string) {
  const prior = parsedChecks(raw, Date.parse(at));
  return JSON.stringify([...prior, { timeFrom: window.timeFrom, timeTo: window.timeTo, at }].slice(-64));
}

export function nextCashCheck(db: DatabaseSync, accountId: string, now: string,
  reviewedFrom: string, rawChecks: string | null): Window | null {
  const end = Date.parse(now), from = Date.parse(reviewedFrom);
  if (!Number.isFinite(end) || !Number.isFinite(from) || from >= end || reviewedFrom < FLOOR) return null;
  const checks = parsedChecks(rawChecks, end);
  // Only retry dates already traversed by the descending export audit. The
  // regular cursor will collect earlier deposits. Never advance it here.
  const months = new Map<string, number>();
  for (const row of db.prepare(`
    SELECT occurred_at, amount_czk FROM transactions
    WHERE provider='trading212' AND account_id=? AND external_id LIKE 'cash:%'
      AND ((kind='deposit' AND flow_scope='unclassified' AND category='cash_in_unclassified')
        OR (kind='income' AND category='card_cashback' AND source_label='Trading 212 card cashback · inferred'))
      AND COALESCE(raw_json,'') NOT LIKE '%financeOsCardExport%'
    ORDER BY occurred_at, id
  `).iterate(accountId)) {
    const ms = Date.parse(String(row.occurred_at));
    if (!Number.isFinite(ms) || ms < from || ms >= end) continue;
    const iso = new Date(ms).toISOString();
    if (checks.some(c => c.timeFrom <= iso && iso < c.timeTo)) continue;
    const month = iso.slice(0, 7);
    const value = typeof row.amount_czk === "number" && Number.isFinite(row.amount_czk) ? Math.abs(row.amount_czk) : 0;
    months.set(month, (months.get(month) ?? 0) + value);
  }
  const month = [...months].sort(([a,x],[b,y]) => y-x || a.localeCompare(b))[0]?.[0];
  if (!month) return null;
  const start = Date.parse(month + "-01T00:00:00Z");
  const next = new Date(start);
  next.setUTCMonth(next.getUTCMonth() + 1);
  // One-day overlap catches provider-local midnight on both boundaries.
  return {
    timeFrom: new Date(Math.max(Date.parse(FLOOR), start - DAY)).toISOString(),
    timeTo: new Date(Math.min(end, next.getTime() + DAY)).toISOString(),
  };
}
