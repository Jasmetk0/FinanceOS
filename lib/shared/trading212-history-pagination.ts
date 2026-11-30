/** Cursor walking for the Trading 212 public history API. No DB or credentials. */
type Item = Record<string, unknown>;
type Options = {
  initialPath: string;
  historicalCursor: string | null;
  recentCursor: string | null;
  fullScan: boolean;
  budget: number;
  read: (path: string) => Promise<unknown>;
  validatePath: (path: string) => void;
  key: (item: Item) => string;
  known: (item: Item) => boolean;
};

export async function collectTrading212History(options: Options) {
  const { initialPath, historicalCursor, recentCursor, fullScan, budget,
    read, validatePath, key, known } = options;
  if (!Number.isInteger(budget) || budget < 3) throw new RangeError("Invalid history page budget.");
  const items = new Map<string, Item>();
  let requests = 0;
  // A continuation from a previous incremental pass must not stop at an
  // already-known page: those pages may have been imported by the old-history
  // traversal in the meantime, before the remainder of this recent pass.
  async function walk(start: string, limit: number, stopAtKnown: boolean) {
    const seen = new Set<string>();
    let path: string | null = start;
    for (let i = 0; i < limit && path !== null; i++) {
      validatePath(path);
      if (seen.has(path)) throw new Error("Trading 212 returned a repeated history cursor.");
      seen.add(path);
      const raw = await read(path);
      requests++;
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
        throw new Error("Trading 212 history page has no valid object.");
      }
      const result = raw as Record<string, unknown>;
      if (!Array.isArray(result.items) || result.items.some(item =>
        !item || typeof item !== "object" || Array.isArray(item))) {
        throw new Error("Trading 212 history page has no valid items array.");
      }
      const next = result.nextPagePath;
      // The official contract uses an explicit null at the end. Missing,
      // empty or mistyped cursors must not silently mark history complete.
      if (next !== null && (typeof next !== "string" || !next.trim())) {
        throw new Error("Trading 212 history page has no valid nextPagePath.");
      }
      if (typeof next === "string") {
        validatePath(next);
        if (seen.has(next)) throw new Error("Trading 212 returned a repeated history cursor.");
        if (!result.items.length) throw new Error("Trading 212 returned an empty nonterminal history page.");
      }
      const rows = result.items as Item[];
      for (const row of rows) {
        const id = key(row);
        if (!items.has(id)) items.set(id, row);
      }
      if (stopAtKnown && rows.length > 0 && rows.every(known)) return null;
      path = next as string | null;
    }
    return path;
  }

  let nextRecent: string | null | undefined;
  let nextHistorical: string | null | undefined;
  // Reserve two requests for the recent stream when resuming older history.
  // Any overflow has its own durable cursor, independent of the deep audit.
  if (!fullScan || historicalCursor || recentCursor) {
    nextRecent = await walk(recentCursor || initialPath,
      fullScan ? 2 : budget, !recentCursor);
  }
  if (fullScan) {
    nextHistorical = await walk(historicalCursor || initialPath, budget - requests, false);
  }
  return { items: [...items.values()], nextRecent, nextHistorical, requests };
}
