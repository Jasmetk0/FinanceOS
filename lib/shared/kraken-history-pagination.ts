type Item = Record<string, unknown>;
type Options = {
  field: "trades" | "ledger";
  stopAtKnownPage: boolean;
  read: (cursor: string | null) => Promise<unknown>;
  known: (entries: Array<[string, Item]>) => boolean;
  maxPages?: number;
};

function object(value: unknown): value is Item {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * Kraken's count is not a total. Only exhausting cursor.next completes a scan.
 * Both callers request 50 rows per page (Ledgers has a fixed page size of 50).
 * Official contract checked 2026-12-11:
 * https://docs.kraken.com/api-reference/account-data/get-trades-history
 * https://docs.kraken.com/api-reference/account-data/get-ledgers-info
 */
export const KRAKEN_HISTORY_AUDIT_VERSION = 2;

/** Older count-based checkpoints may have stopped before the end of history. */
export function requiresKrakenDeepAudit(audit: unknown, now = Date.now()): boolean {
  if (!object(audit) || audit.lastDeepAuditVersion !== KRAKEN_HISTORY_AUDIT_VERSION ||
      typeof audit.lastDeepAuditAt !== "string") return true;
  const last = Date.parse(audit.lastDeepAuditAt);
  return !Number.isFinite(last) || last > now || now - last >= 7 * 24 * 60 * 60 * 1000;
}

export async function collectKrakenHistory({
  field, stopAtKnownPage, read, known, maxPages = 10_000,
}: Options) {
  if (!Number.isSafeInteger(maxPages) || maxPages < 1 || maxPages > 10_000) {
    throw Error("Invalid Kraken history page limit");
  }
  const entries: Array<[string, Item]> = [];
  const seen = new Set<string>();
  const cursors = new Set<string>();
  let cursor: string | null = null;
  let pagesScanned = 0;
  while (true) {
    if (pagesScanned >= maxPages) throw Error("Kraken history page limit exceeded");
    const response = await read(cursor);
    pagesScanned++;
    if (!object(response) || !object(response[field])) {
      throw Error("Invalid Kraken history page");
    }
    const page: Array<[string, Item]> = [];
    for (const [id, value] of Object.entries(response[field])) {
      if (!id.trim() || !object(value) || seen.has(id)) {
        throw Error("Invalid or repeated Kraken history entry");
      }
      seen.add(id);
      page.push([id, value]);
    }
    if (page.length > 50) throw Error("Invalid Kraken history page size");
    const cursorInfo = response.cursor;
    if (cursorInfo != null && !object(cursorInfo)) {
      throw Error("Invalid Kraken history cursor");
    }
    const next = cursorInfo == null ? null : cursorInfo.next;
    if (next != null && (typeof next !== "string" || !next.trim())) {
      throw Error("Invalid Kraken history cursor");
    }
    if (typeof next === "string") {
      if (!page.length) throw Error("Incomplete Kraken history page");
      if (cursors.has(next)) throw Error("Repeated Kraken history cursor");
      cursors.add(next);
    }
    // A known-page cutoff is an incremental scan, even on a terminal page.
    if (stopAtKnownPage && page.length && known(page)) {
      return { entries, pagesScanned, providerCount: null, receivedCount: seen.size, complete: false };
    }
    entries.push(...page);
    if (next == null) {
      return { entries, pagesScanned, providerCount: null, receivedCount: seen.size, complete: true };
    }
    cursor = next;
  }
}
