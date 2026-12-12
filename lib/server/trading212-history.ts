import {countUnresolvedTradeCash} from "@/lib/server/trading212-cash-audit";
import { getDb } from "@/lib/server/db";
import { reconstructTrading212Cash } from "@/lib/server/trading212-daily-cash";
import { getCzkRates, maybeToCzk } from "@/lib/server/fx";
import {trading212HistoryTraversalComplete,trading212ExportBackfillComplete} from "@/lib/shared/trading212-history-coverage.mjs";

type JsonObject = Record<string, unknown>;

interface PriceAsset {
  id: string;
  symbol: string;
  name: string;
  currency: string;
  isin: string | null;
  listingSymbol: string | null;
  firstTradeDate: string;
  heldNow: boolean;
  lastTradeDate: string;
}

interface YahooQuote {
  symbol?: string;
  quoteType?: string;
}

interface YahooChartResult {
  meta?: { currency?: string; symbol?: string };
  timestamp?: number[];
  indicators?: {
    quote?: Array<{ close?: Array<number | null> }>;
  };
  events?: {
    splits?: Record<
      string,
      {
        date?: number;
        numerator?: number;
        denominator?: number;
        splitRatio?: string;
      }
    >;
  };
}

interface PriceFetchResult {
  assetId: string;
  resolvedSymbol: string | null;
  imported: number;
  error: string | null;
}

export interface Trading212DailyHistoryResult {
  firstDate: string | null;
  lastDate: string | null;
  assetsTotal: number;
  assetsAttempted: number;
  assetsResolved: number;
  assetsPending: number;
  pricesImported: number;
  snapshotsWritten: number;
  reconstructedDays: number;
  partialDays: number;
  openingCashResidualCzk: number | null;
  quantityMismatchCount: number;
  unresolvedAssets: string[];
}

const PROVIDER = "trading212";
const PRICE_SOURCE_PREFIX = "yahoo:";
const MAX_PRICE_ASSETS_PER_SYNC = 40;
const FETCH_CONCURRENCY = 4;
const REQUEST_TIMEOUT_MS = 15_000;

function num(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function safeJson(value: unknown): JsonObject {
  if (!value) return {};
  try {
    const parsed = JSON.parse(String(value));
    return parsed && typeof parsed === "object"
      ? (parsed as JsonObject)
      : {};
  } catch {
    return {};
  }
}

function addDays(date: string, days: number) {
  const parsed = new Date(date + "T12:00:00.000Z");
  parsed.setUTCDate(parsed.getUTCDate() + days);
  return parsed.toISOString().slice(0, 10);
}

function unixSeconds(date: string) {
  return Math.floor(new Date(date + "T00:00:00.000Z").getTime() / 1000);
}

function stateKey(prefix: string, assetId: string) {
  return "daily_history:" + prefix + ":" + assetId;
}

function getState(key: string): string | null {
  const row = getDb()
    .prepare(
      "SELECT value FROM provider_sync_state WHERE provider = ? AND key = ?",
    )
    .get(PROVIDER, key);
  return row?.value === null || row?.value === undefined
    ? null
    : String(row.value);
}

function setState(key: string, value: string) {
  getDb()
    .prepare(`
      INSERT INTO provider_sync_state(provider, key, value, updated_at)
      VALUES(?, ?, ?, ?)
      ON CONFLICT(provider, key) DO UPDATE SET
        value = excluded.value,
        updated_at = excluded.updated_at
    `)
    .run(PROVIDER, key, value, new Date().toISOString());
}

async function fetchJson<T>(url: string): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      headers: {
        Accept: "application/json",
        "User-Agent": "FinanceOS/1.0 (local personal portfolio tracker)",
      },
      cache: "no-store",
      signal: controller.signal,
    });
    if (!response.ok) throw new Error("HTTP " + response.status);
    return (await response.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

function yahooCurrency(value: string) {
  const raw = value.trim();
  if (raw === "GBp" || raw.toUpperCase() === "GBX") return "GBX";
  return raw.toUpperCase();
}

async function probeYahooSymbol(symbol: string): Promise<{
  symbol: string;
  currency: string;
} | null> {
  if (!symbol) return null;
  const now = Math.floor(Date.now() / 1000);
  const from = now - 7 * 24 * 60 * 60;
  const url =
    "https://query1.finance.yahoo.com/v8/finance/chart/" +
    encodeURIComponent(symbol) +
    "?period1=" +
    from +
    "&period2=" +
    (now + 24 * 60 * 60) +
    "&interval=1d&events=splits";
  try {
    const payload = await fetchJson<{
      chart?: { result?: YahooChartResult[] | null };
    }>(url);
    const result = payload.chart?.result?.[0];
    if (!result?.meta?.symbol) return null;
    return {
      symbol: String(result.meta.symbol),
      currency: yahooCurrency(String(result.meta.currency || "")),
    };
  } catch {
    return null;
  }
}

async function resolveYahooSymbol(asset: PriceAsset): Promise<string | null> {
  const key = stateKey("yahoo_symbol", asset.id);
  const cached = getState(key);
  if (cached) {
    const parsed = safeJson(cached);
    if (typeof parsed.symbol === "string" && parsed.symbol &&
        (!parsed.currency || yahooCurrency(String(parsed.currency)) === asset.currency) &&
        (parsed.resolvedBy === "isin-search" || parsed.symbol.toUpperCase() === asset.listingSymbol?.toUpperCase() ||
          parsed.symbol.toUpperCase().split(".")[0] === asset.symbol.toUpperCase())) {
      return parsed.symbol;
    }
    if (parsed.unresolved === true) {
      const attemptedAt =
        typeof parsed.attemptedAt === "string"
          ? new Date(parsed.attemptedAt).getTime()
          : 0;
      // A temporary market-data outage must not permanently blacklist an asset.
      if (
        Number.isFinite(attemptedAt) &&
        Date.now() - attemptedAt < 24 * 60 * 60 * 1000
      ) {
        return null;
      }
    }
  }

  if (
    asset.currency === "USD" &&
    /^[A-Z0-9.^-]{1,16}$/i.test(asset.symbol)
  ) {
    const direct = await probeYahooSymbol(asset.symbol);
    if (direct && yahooCurrency(direct.currency) === asset.currency) {
      setState(
        key,
        JSON.stringify({
          symbol: direct.symbol,
          currency: direct.currency,
          resolvedBy: "direct-symbol",
        }),
      );
      return direct.symbol;
    }
  }

  const queries = [asset.isin, asset.symbol, asset.name].filter(
    (value): value is string => Boolean(value && value.trim()),
  );

  for (const query of queries) {
    try {
      const url =
        "https://query1.finance.yahoo.com/v1/finance/search?q=" +
        encodeURIComponent(query) +
        "&quotesCount=10&newsCount=0&listsCount=0";
      const payload = await fetchJson<{ quotes?: YahooQuote[] }>(url);
      const quotes = Array.isArray(payload.quotes) ? payload.quotes : [];
      const candidates = quotes
        .filter((quote) => {
          const type = String(quote.quoteType || "").toUpperCase();
          return Boolean(quote.symbol) && ["EQUITY", "ETF"].includes(type);
        })
        .sort((left, right) => {
          const leftExact =
            String(left.symbol || "").toUpperCase() === asset.symbol.toUpperCase()
              ? 1
              : 0;
          const rightExact =
            String(right.symbol || "").toUpperCase() === asset.symbol.toUpperCase()
              ? 1
              : 0;
          return rightExact - leftExact;
        });

      for (const candidate of candidates.slice(0, 3)) {
        const probed = await probeYahooSymbol(String(candidate.symbol || ""));
        if (!probed || yahooCurrency(probed.currency) !== asset.currency) continue;
        // A search hit by name alone does not establish instrument identity.
        const listing = probed.symbol.toUpperCase();
        if (query !== asset.isin && listing !== asset.listingSymbol?.toUpperCase() &&
            listing.split(".")[0] !== asset.symbol.toUpperCase()) continue;
        setState(
          key,
          JSON.stringify({
            symbol: probed.symbol,
            currency: probed.currency,
            resolvedBy:
              query === asset.isin
                ? "isin-search"
                : query === asset.symbol
                  ? "symbol-search"
                  : "name-search",
          }),
        );
        return probed.symbol;
      }
    } catch {
      // Try the next identity candidate.
    }
  }

  setState(
    key,
    JSON.stringify({
      unresolved: true,
      attemptedAt: new Date().toISOString(),
    }),
  );
  return null;
}

function splitRatio(event: {
  numerator?: number;
  denominator?: number;
  splitRatio?: string;
}) {
  const numerator = Number(event.numerator);
  const denominator = Number(event.denominator);
  if (
    Number.isFinite(numerator) &&
    Number.isFinite(denominator) &&
    numerator > 0 &&
    denominator > 0
  ) {
    return numerator / denominator;
  }

  const raw = String(event.splitRatio || "");
  const match = raw.match(/^\s*([\d.]+)\s*[:/]\s*([\d.]+)\s*$/);
  if (!match) return null;
  const left = Number(match[1]);
  const right = Number(match[2]);
  return Number.isFinite(left) &&
    Number.isFinite(right) &&
    left > 0 &&
    right > 0
    ? left / right
    : null;
}

async function fetchAssetPrices(
  asset: PriceAsset,
  startDate: string,
): Promise<PriceFetchResult> {
  const symbol = process.env.FINANCEOS_EXTERNAL_PRICE_FETCH === "off"
    ? null : await resolveYahooSymbol(asset);
  if (!symbol) {
    return {
      assetId: asset.id,
      resolvedSymbol: null,
      imported: 0,
      error: "price symbol unresolved",
    };
  }

  const db = getDb();
  const today = new Date().toISOString().slice(0, 10);
  // The caller supplies the first missing date, which can be years before
  // the newest quote after an earlier page of orders has been imported.
  const fetchFrom = addDays(startDate, -7);

  try {
    const url =
      "https://query1.finance.yahoo.com/v8/finance/chart/" +
      encodeURIComponent(symbol) +
      "?period1=" +
      unixSeconds(fetchFrom) +
      "&period2=" +
      unixSeconds(addDays(today, 2)) +
      "&interval=1d&events=splits";
    const payload = await fetchJson<{
      chart?: { result?: YahooChartResult[] | null };
    }>(url);
    const result = payload.chart?.result?.[0];
    if (!result) throw new Error("empty price response");

    const timestamps = Array.isArray(result.timestamp) ? result.timestamp : [];
    const closes = result.indicators?.quote?.[0]?.close ?? [];
    const currency = yahooCurrency(String(result.meta?.currency || ""));
    if (!currency || currency !== yahooCurrency(asset.currency) ||
        result.meta?.symbol?.toUpperCase() !== symbol.toUpperCase()) {
      throw Error("Price response does not match the selected listing and currency.");
    }
    const importedAt = new Date().toISOString();
    const prepared: Array<{
      date: string;
      close: number;
      closeCzk: number | null;
    }> = [];

    for (let index = 0; index < timestamps.length; index += 1) {
      const close = Number(closes[index]);
      if (!Number.isFinite(close) || close <= 0) continue;
      const date = new Date(timestamps[index] * 1000)
        .toISOString()
        .slice(0, 10);
      if (date >= today) continue; // An open session is not a closing price.
      const closeCzk = await maybeToCzk(close, currency, date);
      prepared.push({ date, close, closeCzk });
    }

    const splits = Object.values(result.events?.splits ?? {})
      .map((event) => {
        const ratio = splitRatio(event);
        const dateValue = Number(event.date);
        if (!ratio || !Number.isFinite(dateValue)) return null;
        return {
          date: new Date(dateValue * 1000).toISOString().slice(0, 10),
          ratio,
        };
      })
      .filter(
        (item): item is { date: string; ratio: number } => item !== null,
      );

    const previousSplits = safeJson(getState(stateKey("splits", asset.id)));
    const mergedSplits = new Map<string, number>();
    if (Array.isArray(previousSplits.items)) {
      for (const item of previousSplits.items) {
        if (!item || typeof item !== "object") continue;
        const row = item as Record<string, unknown>;
        if (
          typeof row.date === "string" &&
          Number.isFinite(Number(row.ratio))
        ) {
          mergedSplits.set(row.date, Number(row.ratio));
        }
      }
    }
    for (const item of splits) mergedSplits.set(item.date, item.ratio);
    const insert = db.prepare(`
      INSERT INTO asset_prices(
        asset_id, price_date, close, currency, close_czk, source, imported_at
      )
      VALUES(?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(asset_id, price_date) DO UPDATE SET
        close = excluded.close,
        currency = excluded.currency,
        close_czk = excluded.close_czk,
        source = excluded.source,
        imported_at = excluded.imported_at
      WHERE asset_prices.source LIKE 'yahoo:%'
        AND (excluded.close_czk > 0 OR asset_prices.close_czk IS NULL)
    `);

    db.exec("BEGIN IMMEDIATE;");
    try {
      setState(
        stateKey("splits", asset.id),
        JSON.stringify({
          items: [...mergedSplits]
            .sort(([left], [right]) => left.localeCompare(right))
            .map(([date, ratio]) => ({ date, ratio })),
        }),
      );
      for (const row of prepared) {
        insert.run(
          asset.id,
          row.date,
          row.close,
          currency,
          row.closeCzk,
          PRICE_SOURCE_PREFIX + symbol,
          importedAt,
        );
      }
      db.exec("COMMIT;");
    } catch (error) {
      db.exec("ROLLBACK;");
      throw error;
    }

    return {
      assetId: asset.id,
      resolvedSymbol: symbol,
      imported: prepared.length,
      error: null,
    };
  } catch (error) {
    return {
      assetId: asset.id,
      resolvedSymbol: symbol,
      imported: 0,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

async function mapLimited<T, R>(
  values: T[],
  limit: number,
  mapper: (value: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(values.length);
  let cursor = 0;

  async function worker() {
    while (cursor < values.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await mapper(values[index]);
    }
  }

  await Promise.all(
    Array.from(
      { length: Math.max(1, Math.min(limit, values.length)) },
      () => worker(),
    ),
  );
  return results;
}

function quantityDelta(kind: string, quantity: number) {
  if (!Number.isFinite(quantity) || quantity === 0) return 0;
  if (kind === "buy") return Math.abs(quantity);
  if (kind === "sell") return -Math.abs(quantity);
  if (kind === "transfer" || kind === "adjustment") return quantity;
  return 0;
}

function approximatelyEqual(left: number, right: number) {
  const tolerance = Math.max(
    1e-8,
    Math.abs(left) * 1e-6,
    Math.abs(right) * 1e-6,
  );
  return Math.abs(left - right) <= tolerance;
}

function listCalendarDays(first: string, last: string) {
  const days: string[] = [];
  for (let cursor = first; cursor <= last; cursor = addDays(cursor, 1)) {
    days.push(cursor);
  }
  return days;
}

export async function syncTrading212DailyHistory(
  accountId: string,
): Promise<Trading212DailyHistoryResult> {
  const db = getDb();
  const account = db
    .prepare(`
      SELECT id, cash_value_czk, total_value_czk, raw_json
      FROM accounts
      WHERE id = ? AND provider = 'trading212'
      LIMIT 1
    `)
    .get(accountId);
  if (!account) throw new Error("Trading 212 account not found.");

  const transactionRange = db
    .prepare(`
      SELECT MIN(substr(occurred_at, 1, 10)) AS first_date,
             MAX(substr(occurred_at, 1, 10)) AS last_date
      FROM transactions
      WHERE account_id = ?
        AND provider = 'trading212'
        AND COALESCE(raw_json, '') NOT LIKE '%"enrichmentOnly":true%'
    `)
    .get(accountId);
  const firstDate = transactionRange?.first_date
    ? String(transactionRange.first_date)
    : null;
  const today = new Date().toISOString().slice(0, 10);

  if (!firstDate) {
    return {
      firstDate: null,
      lastDate: null,
      assetsTotal: 0,
      assetsAttempted: 0,
      assetsResolved: 0,
      assetsPending: 0,
      pricesImported: 0,
      snapshotsWritten: 0,
      reconstructedDays: 0,
      partialDays: 0,
      openingCashResidualCzk: null,
      quantityMismatchCount: 0,
      unresolvedAssets: [],
    };
  }

  const assetRows = db
    .prepare(`
      SELECT
        a.id, a.symbol, a.name, a.currency, a.isin, a.listing_symbol,
        MIN(substr(t.occurred_at, 1, 10)) AS first_trade_date,
        MAX(substr(t.occurred_at, 1, 10)) AS last_trade_date,
        CASE WHEN h.id IS NULL THEN 0 ELSE 1 END AS held_now
      FROM transactions t
      JOIN assets a ON a.id = t.asset_id
      LEFT JOIN holdings h
        ON h.account_id = t.account_id
       AND h.asset_id = t.asset_id
       AND ABS(h.quantity) > 1e-12
      WHERE t.account_id = ?
        AND t.provider = 'trading212'
        AND t.quantity IS NOT NULL
        AND COALESCE(t.category,'') <> 'trading212_order_review'
        AND COALESCE(t.raw_json,'') NOT LIKE '%"enrichmentOnly":true%'
        AND t.kind IN ('buy', 'sell', 'transfer', 'adjustment')
      GROUP BY
        a.id, a.symbol, a.name, a.currency, a.isin, a.listing_symbol,
        held_now
      ORDER BY held_now DESC, first_trade_date ASC, a.symbol ASC, a.id ASC
    `)
    .all(accountId);

  const assets: PriceAsset[] = assetRows.map((row) => ({
    id: String(row.id),
    symbol: String(row.symbol),
    name: String(row.name),
    currency: String(row.currency).toUpperCase(),
    isin: row.isin ? String(row.isin) : null,
    listingSymbol: row.listing_symbol ? String(row.listing_symbol) : null,
    firstTradeDate: String(row.first_trade_date),
    lastTradeDate: String(row.last_trade_date),
    heldNow: num(row.held_now) > 0,
  }));

  // A fresh tail does not prove that the beginning or the middle is priced.
  // Limit sold assets to their holding period. Friday closes cover weekends.
  const readCoverage = db.prepare(`
    SELECT MIN(price_date) AS first_date, MAX(price_date) AS last_date,
      MIN(CASE WHEN julianday(price_date)-julianday(previous)>
        CASE strftime('%w',previous) WHEN '5' THEN 3 WHEN '6' THEN 2 ELSE 1 END
        THEN previous END) AS gap
    FROM (
      SELECT price_date, LAG(price_date) OVER (ORDER BY price_date) AS previous
      FROM asset_prices WHERE asset_id=? AND price_date BETWEEN ? AND ?
        AND typeof(close_czk) IN ('integer','real') AND close_czk>0 AND close_czk<=1.7976931348623157e308
    )
  `);
  const refreshFrom = (asset: PriceAsset) => {
    let through = addDays(asset.heldNow ? today : asset.lastTradeDate, -1);
    while ([0, 6].includes(new Date(through + "T00:00:00Z").getUTCDay())) through = addDays(through, -1);
    if (through < asset.firstTradeDate) return null;
    const coverage = readCoverage.get(asset.id, asset.firstTradeDate, through);
    if (!coverage?.first_date || String(coverage.first_date) > asset.firstTradeDate) return asset.firstTradeDate;
    if (coverage.gap) {
      // A single missing weekday may be a failed import or a market holiday.
      // Retry the gap, then avoid redownloading years of data on every sync
      // when the exchange really was closed. New tail quotes remain eligible.
      const last = safeJson(getState(stateKey("gap_check", asset.id)));
      if (last.from !== coverage.gap || typeof last.at !== "string" ||
          last.at > today || last.at <= addDays(today, -7)) return String(coverage.gap);
    }
    return String(coverage.last_date) < through ? String(coverage.last_date) : null;
  };
  const cursorKey = stateKey("price_cursor", accountId);
  const lastId = getState(cursorKey);
  const start = assets.findIndex(asset => asset.id === lastId) + 1;
  const attempted: Array<{ asset: PriceAsset; from: string }> = [];
  for (let i = 0; i < assets.length && attempted.length < MAX_PRICE_ASSETS_PER_SYNC; i++) {
    const asset = assets[(start + i) % assets.length];
    const from = refreshFrom(asset);
    if (from) attempted.push({ asset, from });
  }
  const priceResults = await mapLimited(
    attempted, FETCH_CONCURRENCY, ({ asset, from }) => fetchAssetPrices(asset, from),
  );
  for (let i = 0; i < attempted.length; i++) {
    const { asset, from } = attempted[i];
    if (priceResults[i].imported > 0) {
      setState(stateKey("gap_check", asset.id), JSON.stringify({ from, at: today }));
    }
  }
  // Even an unresolved or delisted symbol must relinquish its batch slot.
  if (attempted.length) setState(cursorKey, attempted[attempted.length - 1].asset.id);
  const pricesImported = priceResults.reduce((sum, item) => sum + item.imported, 0);
  const hasPrice = db.prepare(
    "SELECT 1 FROM asset_prices WHERE asset_id=? AND close_czk>0 AND typeof(close_czk) IN ('integer','real') LIMIT 1",
  );
  const unresolvedAssets = assets.filter(asset => !hasPrice.get(asset.id)).map(asset => asset.symbol);
  const resolvedAssets = assets.length - unresolvedAssets.length;
  const assetsPending = assets.filter(asset => refreshFrom(asset) !== null).length;

  const quantityRows = db
    .prepare(`
      SELECT
        asset_id, kind, category, substr(occurred_at, 1, 10) AS day, quantity
      FROM transactions
      WHERE account_id = ?
        AND provider = 'trading212'
        AND asset_id IS NOT NULL
        AND quantity IS NOT NULL
        AND COALESCE(category,'') <> 'trading212_order_review'
        AND COALESCE(raw_json,'') NOT LIKE '%"enrichmentOnly":true%'
        AND kind IN ('buy', 'sell', 'transfer', 'adjustment')
      ORDER BY occurred_at ASC
    `)
    .all(accountId);

  // A broker split has two signed unit adjustments, not two cash trades.
  // Merge the pair into one event before applying any market-data split.
  const brokerPairs = new Map<string, Map<string, number[]>>();
  const splitConflicts = new Set<string>();
  const quantityEvents = new Map<
    string,
    Array<{ date: string; delta: number }>
  >();
  for (const row of quantityRows) {
    const assetId = String(row.asset_id);
    const delta = quantityDelta(String(row.kind), num(row.quantity));
    if (row.category === "trading212_stock_split") {
      const byDay = brokerPairs.get(assetId) ?? new Map<string, number[]>();
      const day = String(row.day);
      byDay.set(day,[...(byDay.get(day) ?? []),delta]);
      brokerPairs.set(assetId,byDay);
      continue;
    }
    if (delta === 0) continue;
    const items = quantityEvents.get(assetId) ?? [];
    items.push({ date: String(row.day), delta });
    quantityEvents.set(assetId, items);
  }

  const splitsByAsset = new Map<
    string,
    Array<{ date: string; ratio: number; before?: number; after?: number }>
  >();
  for (const asset of assets) {
    const parsed = safeJson(getState(stateKey("splits", asset.id)));
    const items = Array.isArray(parsed.items) ? parsed.items : [];
    splitsByAsset.set(
      asset.id,
      items
        .map((item) => {
          if (!item || typeof item !== "object") return null;
          const row = item as Record<string, unknown>;
          const ratio = Number(row.ratio);
          return typeof row.date === "string" && row.date >= firstDate && row.date <= today &&
            Number.isFinite(ratio) &&
            ratio > 0
            ? { date: row.date, ratio }
            : null;
        })
        .filter(
          (item): item is { date: string; ratio: number } => item !== null,
        )
        .sort((left, right) => left.date.localeCompare(right.date)),
    );
  }

  for (const [assetId, pairs] of brokerPairs) {
    const splits = splitsByAsset.get(assetId) ?? [];
    for (const [date, legs] of pairs) {
      const [old, next] = legs.sort((a,b)=>a-b);
      if (legs.length !== 2 || !(old < 0 && next > 0) || date > today) {
        splitConflicts.add(assetId);
        continue;
      }
      const ratio = next / -old;
      const sameDay = splits.find(s=>s.date === date);
      if (!Number.isFinite(ratio) || (sameDay && !approximatelyEqual(sameDay.ratio,ratio))) {
        splitConflicts.add(assetId);
        continue;
      }
      const event = {date, ratio, before:-old, after:next};
      if (sameDay) Object.assign(sameDay,event);
      else splits.push(event);
    }
    splitsByAsset.set(assetId,splits.sort((a,b)=>a.date.localeCompare(b.date)));
  }
  const calendarDays = listCalendarDays(firstDate, today);
  const finalQuantities = new Map<string, number>();
  for (const asset of assets) {
    let quantity = 0;
    let eventIndex = 0;
    let splitIndex = 0;
    const events = quantityEvents.get(asset.id) ?? [];
    const splits = splitsByAsset.get(asset.id) ?? [];
    for (const date of calendarDays) {
      while (splitIndex < splits.length && splits[splitIndex].date === date) {
        const event = splits[splitIndex];
        if (event.before !== undefined && !approximatelyEqual(quantity,event.before)) splitConflicts.add(asset.id);
        quantity = event.after ?? quantity * event.ratio;
        splitIndex += 1;
      }
      while (eventIndex < events.length && events[eventIndex].date === date) {
        quantity += events[eventIndex].delta;
        eventIndex += 1;
      }
    }
    finalQuantities.set(asset.id, quantity);
  }

  const holdingRows = db
    .prepare(`
      SELECT asset_id, quantity
      FROM holdings
      WHERE account_id = ?
    `)
    .all(accountId);
  const holdingByAsset = new Map(
    holdingRows.map((row) => [String(row.asset_id), num(row.quantity)]),
  );
  const quantityMismatchAssets = new Set<string>(splitConflicts);
  for (const asset of assets) {
    const reconstructed = finalQuantities.get(asset.id) ?? 0;
    const current = holdingByAsset.get(asset.id) ?? 0;
    if (!approximatelyEqual(reconstructed, current)) {
      quantityMismatchAssets.add(asset.id);
    }
  }

  // A holding with no quantity event never appeared in the old asset loop.
  // It can make an apparently cash-only reconstruction materially incomplete.
  const missingHoldings: string[] = [];
  for (const [assetId, held] of holdingByAsset) {
    if (!finalQuantities.has(assetId) && !approximatelyEqual(held, 0)) {
      missingHoldings.push(assetId);
      quantityMismatchAssets.add(assetId);
    }
  }

  const priceRows = db
    .prepare(`
      SELECT asset_id, price_date, close_czk, source, imported_at
      FROM asset_prices
      WHERE asset_id IN (
        SELECT DISTINCT asset_id
        FROM transactions
        WHERE account_id = ?
          AND provider = 'trading212'
          AND asset_id IS NOT NULL
      )
        AND typeof(close_czk) IN ('integer','real') AND close_czk > 0
        AND close_czk <= 1.7976931348623157e308
      ORDER BY price_date ASC
    `)
    .all(accountId);
  const pricesByDate = new Map<
    string,
    Array<{ assetId: string; closeCzk: number }>
  >();
  for (const row of priceRows) {
    const date = String(row.price_date);
    const assetId = String(row.asset_id);
    let closeCzk = num(row.close_czk);
    // Yahoo Close is split-adjusted. Holdings are in the units that existed
    // on each date. Undo only splits already reflected when this price was
    // downloaded. Manually entered closes retain their supplied unit basis.
    if (String(row.source).startsWith("yahoo:")) {
      const imported = String(row.imported_at).slice(0, 10);
      for (const split of splitsByAsset.get(assetId) ?? []) {
        if (date < split.date && split.date <= imported) closeCzk *= split.ratio;
      }
    }
    const items = pricesByDate.get(date) ?? [];
    items.push({ assetId, closeCzk });
    pricesByDate.set(date, items);
  }

  const cashRows = db
    .prepare(`
      SELECT substr(occurred_at, 1, 10) AS day, currency, amount, amount_czk
      FROM transactions
      WHERE account_id = ?
        AND provider = 'trading212'
        AND COALESCE(category,'') <> 'trading212_order_review'
        AND COALESCE(raw_json, '') NOT LIKE '%"enrichmentOnly":true%'
      ORDER BY occurred_at ASC
    `)
    .all(accountId);
  // Use only previous fixings for this account, currency and exact day.
  // This read and all FX requests finish before replacing derived snapshots.
  const readFixings = db.prepare(`
    SELECT raw_json FROM snapshots
    WHERE account_id=? AND recorded_at=? AND source='reconstructed'
  `);
  // A provider snapshot can occupy the date of the previous sync. The
  // account metadata retains that day's rates even when no derived row fits.
  const prior = safeJson(account.raw_json).financeOsHistoricalReconstruction;
  const last = prior && typeof prior === "object" && !Array.isArray(prior) ? prior as JsonObject : {};
  const nativeCash = await reconstructTrading212Cash(calendarDays, cashRows, getCzkRates, date => {
    const saved = safeJson(readFixings.get(accountId,date)?.raw_json);
    const rates = saved.source === "daily-history-reconstruction" ? saved.cashFixings
      : last.lastDate === date ? last.closingCashFixings : null;
    return rates && typeof rates === "object" && !Array.isArray(rates) ? rates as JsonObject : {};
  });
  const unresolvedCashAmounts = nativeCash.invalid;
  const closingCash = nativeCash.series.get(today);
  // A reconciliation difference is evidence of a gap, not money owned
  // on every past date. Never shift the entire chart by today's residual.
  const openingCashResidualCzk = closingCash && !closingCash.missing.length &&
    typeof account.cash_value_czk==="number" && Number.isFinite(account.cash_value_czk)
      ? account.cash_value_czk - closingCash.cashCzk : null;
  const transactionHistoryComplete = trading212HistoryTraversalComplete(getState,["orders","dividends","cash"]);
  // CSV exports are an independent provider ledger; never call historical
  // cash snapshots fully reconstructed while that audit is still pending.
  const unresolvedOrderEvents = Number(db.prepare("SELECT COUNT(*) AS n FROM transactions WHERE account_id=? AND provider='trading212' AND category='trading212_order_review'").get(accountId)?.n ?? 0);
  const unresolvedTradeCash = countUnresolvedTradeCash(db,accountId,today);
  const cashHistoryComplete = unresolvedCashAmounts === 0 && unresolvedOrderEvents === 0 && unresolvedTradeCash === 0 && transactionHistoryComplete &&
    nativeCash.mismatches === 0 && trading212ExportBackfillComplete(getState);

  const insertSnapshot = db.prepare(`
    INSERT INTO snapshots(
      account_id, recorded_at, total_value_czk, cash_value_czk,
      invested_value_czk, source, quality, raw_json
    )
    VALUES(?, ?, ?, ?, ?, 'reconstructed', ?, ?)
    ON CONFLICT(account_id, recorded_at) DO UPDATE SET
      total_value_czk = CASE
        WHEN snapshots.source = 'provider'
        THEN snapshots.total_value_czk
        ELSE excluded.total_value_czk
      END,
      cash_value_czk = CASE
        WHEN snapshots.source = 'provider'
        THEN snapshots.cash_value_czk
        ELSE excluded.cash_value_czk
      END,
      invested_value_czk = CASE
        WHEN snapshots.source = 'provider'
        THEN snapshots.invested_value_czk
        ELSE excluded.invested_value_czk
      END,
      source = CASE
        WHEN snapshots.source = 'provider'
        THEN snapshots.source
        ELSE excluded.source
      END,
      quality = CASE
        WHEN snapshots.source = 'provider'
        THEN snapshots.quality
        ELSE excluded.quality
      END,
      raw_json = CASE
        WHEN snapshots.source = 'provider'
        THEN snapshots.raw_json
        ELSE excluded.raw_json
      END
  `);

  const quantity = new Map<string, number>();
  const eventIndexes = new Map<string, number>();
  const splitIndexes = new Map<string, number>();
  const lastPrices = new Map<string, { date: string; close: number }>();
  let snapshotsWritten = 0;
  let reconstructedDays = 0;
  let partialDays = 0;

  db.exec("BEGIN IMMEDIATE;");
  try {
    db.prepare(
      "DELETE FROM snapshots WHERE account_id = ? AND source = 'reconstructed'",
    ).run(accountId);
    for (const date of calendarDays) {
      const dailyCash = nativeCash.series.get(date)!;
      const cash = dailyCash.cashCzk;

      for (const asset of assets) {
        let currentQuantity = quantity.get(asset.id) ?? 0;
        const splits = splitsByAsset.get(asset.id) ?? [];
        let splitIndex = splitIndexes.get(asset.id) ?? 0;
        while (
          splitIndex < splits.length &&
          splits[splitIndex].date === date
        ) {
          const event = splits[splitIndex];
          currentQuantity = event.after ?? currentQuantity * event.ratio;
          lastPrices.delete(asset.id);
          splitIndex += 1;
        }
        splitIndexes.set(asset.id, splitIndex);

        const events = quantityEvents.get(asset.id) ?? [];
        let eventIndex = eventIndexes.get(asset.id) ?? 0;
        while (
          eventIndex < events.length &&
          events[eventIndex].date === date
        ) {
          currentQuantity += events[eventIndex].delta;
          eventIndex += 1;
        }
        eventIndexes.set(asset.id, eventIndex);
        quantity.set(asset.id, currentQuantity);
      }

      for (const price of pricesByDate.get(date) ?? []) {
        lastPrices.set(price.assetId, { date, close: price.closeCzk });
      }

      let invested = 0;
      const missingPrices: string[] = [];
      const quantityMismatchHeld: string[] = [...missingHoldings];
      const weekday = new Date(date + "T00:00:00Z").getUTCDay();
      const closeDate = weekday === 6 ? addDays(date, -1) : weekday === 0 ? addDays(date, -2) : date;

      for (const asset of assets) {
        const held = quantity.get(asset.id) ?? 0;
        if (splitConflicts.has(asset.id) || held < -1e-12 || (quantityMismatchAssets.has(asset.id) &&
            (Math.abs(held) > 1e-12 || asset.heldNow))) quantityMismatchHeld.push(asset.symbol);
        if (Math.abs(held) <= 1e-12) continue;
        const price = lastPrices.get(asset.id);
        if (!price || (price.date !== date && price.date !== closeDate) ||
            !Number.isFinite(price.close * held) || price.close <= 0) {
          missingPrices.push(asset.symbol);
          continue;
        }
        invested += held * price.close;
      }

      const quality =
        missingPrices.length === 0 &&
        quantityMismatchHeld.length === 0 &&
        dailyCash.missing.length === 0 && dailyCash.negative.length === 0 &&
        cashHistoryComplete && openingCashResidualCzk !== null && Math.abs(openingCashResidualCzk) <= 0.01
          ? "reconstructed"
          : "partial";
      if (quality === "partial") partialDays += 1;
      else reconstructedDays += 1;

      const total = cash + invested;
      insertSnapshot.run(
        accountId,
        date,
        total,
        cash,
        invested,
        quality,
        JSON.stringify({
          source: "daily-history-reconstruction",
          priceSource: "Yahoo Finance chart",
          reconstructedAt: new Date().toISOString(),
          missingPrices,
          cashBalances: dailyCash.units,
          cashFixings: dailyCash.fixings,
          missingCashRates: dailyCash.missing,
          negativeCashBalances: dailyCash.negative,
          cashConversionMismatches: nativeCash.mismatches,
          quantityMismatchAssets: quantityMismatchHeld,
          openingCashResidualCzk,
          cashHistoryComplete,
          unresolvedOrderEvents,
          unresolvedTradeCash,
          unresolvedCashAmounts,
        }),
      );
      snapshotsWritten += 1;
    }
    const metadata = {
      generatedAt: new Date().toISOString(),
      firstDate,
      lastDate: today,
      assetsTotal: assets.length,
      assetsAttempted: attempted.length,
      assetsResolved: resolvedAssets,
      assetsPending,
      pricesImported,
      snapshotsWritten,
      reconstructedDays,
      partialDays,
      openingCashResidualCzk,
      openingCashAnchoredToCurrentProviderBalance: false,
      closingCashFixings: closingCash?.fixings ?? {},
      cashConversionMismatches: nativeCash.mismatches,
      missingCashRateDays: [...nativeCash.series.values()].filter(d=>d.missing.length>0).length,
      negativeCashDays: [...nativeCash.series.values()].filter(d=>d.negative.length>0).length,
      cashHistoryComplete,
      unresolvedOrderEvents,
      unresolvedTradeCash,
      unresolvedCashAmounts,
      transactionHistoryComplete,
      quantityMismatchCount: quantityMismatchAssets.size,
      unresolvedAssets,
      methodology: "transactions + daily closes + CNB historical FX",
      priceSource: "Yahoo Finance chart (best-effort external market data)",
    };

    const accountRaw = safeJson(account.raw_json);
    db.prepare("UPDATE accounts SET raw_json = ? WHERE id = ?").run(
      JSON.stringify({
        ...accountRaw,
        financeOsHistoricalReconstruction: metadata,
      }),
      accountId,
    );
    setState("daily_history:last_result", JSON.stringify(metadata));
    db.exec("COMMIT;");
  } catch (error) {
    db.exec("ROLLBACK;");
    throw error;
  }

  return {
    firstDate,
    lastDate: today,
    assetsTotal: assets.length,
    assetsAttempted: attempted.length,
    assetsResolved: resolvedAssets,
    assetsPending,
    pricesImported,
    snapshotsWritten,
    reconstructedDays,
    partialDays,
    openingCashResidualCzk,
    quantityMismatchCount: quantityMismatchAssets.size,
    unresolvedAssets,
  };
}
