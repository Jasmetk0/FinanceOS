import type { DatabaseSync } from "node:sqlite";
import { normalizeKrakenAssetCode } from "../shared/kraken-pair-resolution.ts";
import { readTradeLeg } from "../shared/kraken-trade-legs.ts";

type Raw = Record<string, unknown>;
type Market = { pair: string; quote: string };
type Price = { close: number; currency: string; source: string; czk: number };
type Day = { date: string; cash: number; invested: number; fixings: Record<string, number> };
type Options = {
  account: string;
  today: string;
  completeScan: boolean;
  unrestricted: boolean;
  spot: boolean;
  incoming: readonly [string, Raw][];
  balances: ReadonlyMap<string, { balance: number }>;
  market: (asset: string) => Market | null;
  candles: (pair: string) => Promise<unknown>;
  rates: (date: string) => Promise<Record<string, number>>;
  offset: number;
};
type Status = "ready" | "restricted" | "unsupported" | "unreconciled" | "unavailable";
type Report = {
  status: Status;
  reconstructedDays: number;
  missingDays: number;
  firstDate: string | null;
  nextOffset: number;
};
type Reconstruction = {
  report: Report;
  days: Day[];
  prices: Array<Price & { asset: string; date: string }>;
};

const DAY = 86_400_000;
const fiat = new Set(["CZK", "EUR", "USD", "GBP", "JPY", "CHF", "CAD", "AUD"]);
function numeric(value: unknown) {
  return typeof value === "number" ? value :
    typeof value === "string" && /^-?\d+(?:\.\d+)?$/.test(value) ? Number(value) : NaN;
}
function closeEnough(a: number, b: number) {
  return Number.isFinite(a) && Number.isFinite(b) &&
    Math.abs(a - b) <= 1e-10 + 16 * Number.EPSILON * Math.max(Math.abs(a), Math.abs(b));
}
function iso(ms: number) {
  return new Date(ms).toISOString().slice(0, 10);
}

export function unavailableKrakenHistory(status: Status = "unavailable"): Reconstruction {
  return { report: { status, reconstructedDays: 0, missingDays: 0, firstDate: null, nextOffset: 0 }, days: [], prices: [] };
}

// Kraken returns a final, still open candle even when 'since' is specified.
// https://docs.kraken.com/api-reference/market-data/get-ohlc-data
export function committedKrakenCloses(result: unknown, pair: string, today: string) {
  const values = new Map<string, number>();
  if (!result || typeof result !== "object" || Array.isArray(result)) return values;
  const keys = Object.keys(result).filter(k => k !== "last");
  const rows = (result as Raw)[pair];
  if (keys.length !== 1 || keys[0] !== pair || !Array.isArray(rows) || rows.length > 721) return values;
  let previous = 0;
  for (const row of rows.slice(0, -1)) {
    if (!Array.isArray(row) || row.length !== 8) return new Map<string, number>();
    const seconds = numeric(row[0]), close = numeric(row[4]);
    if (!Number.isSafeInteger(seconds) || seconds <= previous || seconds % 86400 ||
        seconds >= Date.parse(today) / 1000 || !Number.isFinite(close) || close <= 0) {
      return new Map<string, number>();
    }
    previous = seconds;
    values.set(iso(seconds * 1000), close);
  }
  return values;
}

function readLedger(db: DatabaseSync, options: Options) {
  // TradesHistory is a second view of fills. Only the two native ledger legs
  // (and ledger entries for non-trades) actually change asset balances.
  const entries = new Map<string, Raw>();
  const stored = db.prepare(`
    SELECT substr(external_id,8) AS id,raw_json FROM transactions
      WHERE account_id=? AND provider='kraken' AND external_id LIKE 'ledger:%'
    UNION ALL SELECT ledger_id AS id,raw_json FROM kraken_trade_ledger WHERE account_id=?
  `).all(options.account, options.account);
  for (const row of stored) {
    const id = String(row.id);
    if (!id || entries.has(id)) return null;
    entries.set(id, JSON.parse(String(row.raw_json)));
  }
  const seen = new Set<string>();
  for (const [id, value] of options.incoming) {
    if (!id || seen.has(id)) return null;
    seen.add(id);
    entries.set(id, value);
  }
  // An old, orphaned entry must not silently contaminate the current account.
  if (options.completeScan && entries.size !== seen.size) return null;
  return entries;
}

function replay(entries: Map<string, Raw>, options: Options) {
  type Event = { time: number; date: string; asset: string; delta: number; balance: number };
  const events: Event[] = [];
  const walletDays = new Map<string, Set<string>>();
  for (const [id, raw] of entries) {
    const { asset, amount, fee, date } = readTradeLeg(id, raw);
    const balance = numeric(raw.balance);
    const time = numeric(raw.time);
    if (!asset || !date || date < "2011-01-01" || date > options.today ||
        !/^[A-Z0-9]+(?:\.[BFMS])?$/.test(asset) || amount === null || fee === null ||
        !Number.isFinite(time) || !Number.isFinite(balance) || balance < 0 ||
        ["margin", "rollover", "settled"].includes(String(raw.type)) ||
        (raw.aclass !== undefined && raw.aclass !== "currency")) return null;
    if ((raw.type === "withdrawal" || raw.type === "deposit") && !fiat.has(normalizeKrakenAssetCode(asset))) {
      const assets = walletDays.get(date) ?? new Set<string>();
      assets.add(asset);
      walletDays.set(date, assets);
    }
    events.push({ date, time, asset, delta: amount - fee, balance });
  }
  events.sort((a,b) => a.time - b.time || a.asset.localeCompare(b.asset));
  const balances = new Map<string, number>();
  const changes = new Map<string, Map<string, number>>();
  for (let i = 0; i < events.length;) {
    const { time, asset, date } = events[i];
    let end = i + 1;
    while (end < events.length && events[end].time === time && events[end].asset === asset) end++;
    const group = events.slice(i, end);
    let current = balances.get(asset) ?? 0;
    // Some legs have identical timestamps. Require a chain from the previous
    // balance, independently of the order of API pages or ledger IDs.
    while (group.length) {
      const match = group.findIndex(e => closeEnough(current + e.delta, e.balance));
      if (match < 0) return null;
      current = group.splice(match, 1)[0].balance;
    }
    balances.set(asset, current);
    const day = changes.get(date) ?? new Map<string, number>();
    day.set(asset, current);
    changes.set(date, day);
    i = end;
  }
  for (const asset of new Set([...balances.keys(), ...options.balances.keys()])) {
    if (!closeEnough(balances.get(asset) ?? 0, options.balances.get(asset)?.balance ?? 0)) return null;
  }
  return { changes, walletDays };
}

export async function prepareKrakenHistory(db: DatabaseSync, options: Options): Promise<Reconstruction> {
  if (!options.unrestricted) return unavailableKrakenHistory("restricted");
  if (!options.spot) return unavailableKrakenHistory("unsupported");
  const entries = readLedger(db, options);
  const ledger = entries && replay(entries, options);
  if (!ledger) return unavailableKrakenHistory("unreconciled");
  const { changes, walletDays } = ledger;
  const result = unavailableKrakenHistory("ready");
  const first = changes.keys().next().value;
  if (!first) return result;
  result.report.firstDate = first;

  const cached = new Map<string, number>();
  for (const row of db.prepare(`
    SELECT a.external_id,p.price_date,p.close_czk FROM asset_prices p
    JOIN assets a ON p.asset_id=a.id WHERE a.provider='kraken' AND p.price_date>=? AND p.price_date<?
  `).all(first, options.today)) {
    if (typeof row.close_czk === "number" && Number.isFinite(row.close_czk) && row.close_czk > 0) {
      cached.set(String(row.external_id) + ":" + String(row.price_date), row.close_czk);
    }
  }

  const open = new Map<string, number>();
  const markets = new Map<string, Market>();
  const needed = new Set<string>();
  const from = Date.parse(first), until = Date.parse(options.today);
  if (!Number.isFinite(until) || (until - from) / DAY > 10000) throw Error("Invalid history range");
  const update = (date: string) => {
    for (const [asset, quantity] of changes.get(date) ?? []) {
      if (quantity === 0) open.delete(asset);
      else open.set(asset, quantity);
    }
  };
  // A withdrawal can empty a wallet. Keep that day's close for transfer
  // review, without changing holdings or requiring it to certify a zero NAV.
  const exposed = (date: string) => {
    const wallet = walletDays.get(date);
    if (!wallet) return open;
    const assets = new Map(open);
    for (const asset of wallet) if (!assets.has(asset)) assets.set(asset, 0);
    return assets;
  };
  for (let ms = Math.max(from, until - 720 * DAY); ms < until; ms += DAY) {
    const date = iso(ms);
    if (ms > from && ms === until - 720 * DAY) {
      for (const day of changes.keys()) if (day < date) update(day);
    }
    update(date);
    for (const asset of exposed(date).keys()) {
      if (!fiat.has(normalizeKrakenAssetCode(asset)) && !cached.has(asset + ":" + date)) needed.add(asset);
    }
  }
  open.clear();
  for (const asset of needed) {
    const market = options.market(asset);
    if (market) markets.set(asset, market);
  }
  const pairs = [...new Set([...markets.values()].map(m => m.pair))].sort();
  const prices = new Map<string, Map<string, number>>();
  const offset = Number.isSafeInteger(options.offset) && options.offset >= 0 ? options.offset : 0;
  const budget = Math.min(8, pairs.length);
  for (let i = 0; i < budget; i++) {
    const pair = pairs[(offset + i) % pairs.length];
    try {
      prices.set(pair, committedKrakenCloses(await options.candles(pair), pair, options.today));
    } catch { /* Missing prices leave gaps only on days exposed to this market. */ }
  }
  result.report.nextOffset = pairs.length ? (offset + budget) % pairs.length : 0;

  // A temporary outage must not erase a previously observed daily FX rate.
  // Reuse only the same currency on the same UTC day, always reprice the
  // newly reconciled quantities rather than carrying an old total forward.
  const previousRates = db.prepare(`
    SELECT json_extract(raw_json,'$.fixings') AS fixings FROM snapshots
    WHERE account_id=? AND recorded_at=? AND source='reconstructed'
      AND CASE WHEN json_valid(raw_json) THEN json_extract(raw_json,'$.source') END='kraken-ledger-v1'
  `);
  const failedYears = new Set<string>();
  for (let ms = from; ms < until; ms += DAY) {
    const date = iso(ms);
    update(date);
    let rates: Record<string, number> | undefined;
    const fixings: Record<string, number> = {};
    let fallback: Raw | undefined;
    let cash = 0, invested = 0, complete = true;
    for (const [asset, quantity] of exposed(date)) {
      const code = normalizeKrakenAssetCode(asset);
      const isCash = fiat.has(code);
      const market = markets.get(asset);
      const close = isCash ? 1 : market && prices.get(market.pair)?.get(date);
      const currency = isCash ? code : market?.quote;
      let czk = isCash ? undefined : cached.get(asset + ":" + date);
      if (czk === undefined && close && currency) {
        const year = date.slice(0, 4);
        if (!rates && currency !== "CZK" && !failedYears.has(year)) {
          try { rates = await options.rates(date); } catch { failedYears.add(year); }
        }
        let rate = currency === "CZK" ? 1 : rates?.[currency];
        if (!rate) {
          if (!fallback) {
            const saved = previousRates.get(options.account, date)?.fixings;
            fallback = typeof saved === "string" && saved.startsWith("{") ? JSON.parse(saved) : {};
          }
          rate = numeric(fallback?.[currency]);
        }
        if (rate && rate > 0 && Number.isFinite(rate * close)) {
          fixings[currency] = rate;
          czk = close * rate;
          if (market) result.prices.push({
            asset, date, close, currency, czk, source: "kraken:ohlc:" + market.pair,
          });
        }
      }
      if (quantity === 0) continue;
      if (!czk) { complete = false; continue; }
      if (isCash) cash += quantity * czk;
      else invested += quantity * czk;
    }
    if (complete && Number.isFinite(cash + invested)) result.days.push({ date, cash, invested, fixings });
    else result.report.missingDays++;
  }
  result.report.reconstructedDays = result.days.length;
  return result;
}

// This runs inside the existing synchronous Kraken savepoint. Never replace
// captured provider values or user-imported closes. Missing dates stay gaps.
export function writeKrakenHistory(db: DatabaseSync, account: string, result: Reconstruction, now: string) {
  if (["unavailable", "restricted", "unsupported"].includes(result.report.status)) return;
  const price = db.prepare(`
    INSERT INTO asset_prices(asset_id,price_date,close,currency,close_czk,source,imported_at)
    SELECT id,?,?,?,?,?,? FROM assets WHERE provider='kraken' AND external_id=?
    ON CONFLICT(asset_id,price_date) DO NOTHING
  `);
  for (const p of result.prices) price.run(p.date, p.close, p.currency, p.czk, p.source, now, p.asset);
  db.prepare(`DELETE FROM snapshots WHERE account_id=? AND source='reconstructed'
    AND CASE WHEN json_valid(raw_json) THEN json_extract(raw_json,'$.source') END='kraken-ledger-v1'`).run(account);
  const snapshot = db.prepare(`
    INSERT INTO snapshots(account_id,recorded_at,total_value_czk,cash_value_czk,invested_value_czk,source,quality,raw_json)
    VALUES(?,?,?,?,?,'reconstructed','reconstructed',?) ON CONFLICT(account_id,recorded_at) DO NOTHING
  `);
  const evidence = {source:"kraken-ledger-v1", reconstructedAt:now, reconciledTo:"BalanceEx",
    pricing:"Daily closes and historical CZK fixing", day:"UTC"};
  for (const day of result.days) snapshot.run(account, day.date, day.cash + day.invested, day.cash, day.invested,
    JSON.stringify({ ...evidence, fixings: day.fixings }));
}
