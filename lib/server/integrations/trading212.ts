import { publicSyncError } from "@/lib/server/public-sync-error";
import {assertTrading212AccountSummary} from "@/lib/shared/trading212-account-guard.mjs";
import type {AssetInput,HoldingInput} from "@/lib/server/repository";
import {commitTrading212LedgerBatch} from "@/lib/server/trading212-csv-commit";
import {isExplicitNonTrade,ORDER_REVIEW_CATEGORY,invalidateTrading212OrderHistory} from "@/lib/server/trading212-order-repair";
import {repairTrading212HistoryEvents} from "@/lib/server/trading212-history-evidence";
import {classifyTrading212Distribution} from "@/lib/shared/trading212-distribution";
import type { ProviderId, TransactionKind } from "@/lib/domain";
import { canonicalSecurityIdentity } from "@/lib/shared/finance-normalization.mjs";
import {
  assertTrading212PositionSnapshot,
  trading212PositionValuation,
  trading212PositionUnrealizedPnl,
} from "@/lib/shared/trading212-position-guard.mjs";
import { withProviderSyncLock } from "@/lib/server/provider-sync-lock";
import { maybeToCzk, toCzk } from "@/lib/server/fx";
import {
  getConnectionSecret,
  recordSnapshot,
  replaceHoldings,
  upsertAccount,
  upsertAsset,
  upsertTransaction,
} from "@/lib/server/repository";
import {
  getDb,
  repairTrading212CashSemantics,
} from "@/lib/server/db";
import {
  hasTrading212CardEvidence,
  syncTrading212CardHistory,
} from "@/lib/server/trading212-card";
import { syncTrading212DailyHistory } from "@/lib/server/trading212-history";

import { collectTrading212History } from "@/lib/shared/trading212-history-pagination";

type JsonObject = Record<string, unknown>;

export interface Trading212Credentials {
  apiKey: string;
  apiSecret: string;
}

function asObject(value: unknown): JsonObject {
  return value && typeof value === "object" ? (value as JsonObject) : {};
}

function stringValue(obj: JsonObject, keys: string[], fallback = ""): string {
  for (const key of keys) {
    const value = obj[key];
    if (typeof value === "string" && value) return value;
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
  }
  return fallback;
}

function numberValue(obj: JsonObject, keys: string[], fallback = 0): number {
  for (const key of keys) {
    const value = obj[key];
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (typeof value === "string" && value.trim()) {
      const parsed = Number(value);
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return fallback;
}

function mapAssetClass(type: string): string {
  const normalized = type.toUpperCase();
  if (normalized === "ETF") return "etf";
  if (normalized === "STOCK") return "stock";
  if (normalized.includes("CRYPTO")) return "crypto";
  return "other";
}

function baseUrl(environment: string) {
  return environment === "demo"
    ? "https://demo.trading212.com/api/v0"
    : "https://live.trading212.com/api/v0";
}

function authHeader(credentials: Trading212Credentials) {
  return `Basic ${Buffer.from(
    `${credentials.apiKey}:${credentials.apiSecret}`,
    "utf8",
  ).toString("base64")}`;
}

async function request<T>(
  environment: string,
  credentials: Trading212Credentials,
  path: string,
): Promise<T> {
  const url = path.startsWith("http")
    ? path
    : path.startsWith("/api/v0/")
      ? `${environment === "demo" ? "https://demo.trading212.com" : "https://live.trading212.com"}${path}`
      : `${baseUrl(environment)}${path.startsWith("/") ? path : `/${path}`}`;

  const response = await fetch(url, {
    headers: {
      Authorization: authHeader(credentials),
      Accept: "application/json",
    },
    cache: "no-store",
  });

  if (!response.ok) {
    // Never surface remote response bodies or status text in diagnostics.
    throw new Error(`Trading 212 request failed (HTTP ${response.status}).`);
  }

  return (await response.json()) as T;
}

async function requestOptional<T>(
  environment: string,
  credentials: Trading212Credentials,
  path: string,
): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  try {
    return {
      ok: true,
      data: await request<T>(environment, credentials, path),
    };
  } catch (error) {
    return {
      ok: false,
      error: publicSyncError(error),
    };
  }
}

async function sleep(ms: number) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

const HISTORY_PAGE_BUDGET = 8;
const HISTORY_BACKFILL_VERSION = "v3";
const HISTORY_DEEP_AUDIT_INTERVAL_MS = 7 * 24 * 60 * 60 * 1000;

// Trading 212's historical endpoints share a 6 requests/minute quota.
let historyRequestQueue: Promise<void> = Promise.resolve();
let nextHistoryRequestAt = 0;
async function requestHistoryPage<T>(
  environment: string,
  credentials: Trading212Credentials,
  path: string,
): Promise<T> {
  const turn = historyRequestQueue.then(async () => {
    const waiting = nextHistoryRequestAt - Date.now();
    if (waiting > 0) await sleep(waiting);
    nextHistoryRequestAt = Date.now() + 10_500;
  });
  historyRequestQueue = turn.catch(() => {});
  await turn;
  return request<T>(environment, credentials, path);
}

interface HistoryCheckpoint {
  key: string;
  complete: boolean;
  cursor: string | null;
  completedAt: string | null;
  historicalTouched: boolean;
  recentCursor?: string | null;
}
interface HistoryFetchResult {
  items: JsonObject[];
  checkpoint: HistoryCheckpoint | null;
}
function saveHistoryCheckpoint(checkpoint: HistoryCheckpoint | null) {
  if (!checkpoint) return;
  const prefix = "history_" + HISTORY_BACKFILL_VERSION + ":" + checkpoint.key;
  const db = getDb();
  db.exec("SAVEPOINT financeos_history_checkpoint;");
  try {
    if (checkpoint.historicalTouched) {
      if (checkpoint.complete) {
        setHistorySyncState(prefix + ":complete", "true");
        deleteHistorySyncState(prefix + ":cursor");
        if (checkpoint.completedAt) setHistorySyncState(prefix + ":full_audit_at", checkpoint.completedAt);
      } else if (checkpoint.cursor) {
        setHistorySyncState(prefix + ":cursor", checkpoint.cursor);
      }
    }
    if (checkpoint.recentCursor !== undefined) {
      if (checkpoint.recentCursor) setHistorySyncState(prefix + ":recent_cursor", checkpoint.recentCursor);
      else deleteHistorySyncState(prefix + ":recent_cursor");
    }
    db.exec("RELEASE SAVEPOINT financeos_history_checkpoint;");
  } catch (error) {
    db.exec("ROLLBACK TO SAVEPOINT financeos_history_checkpoint;");
    db.exec("RELEASE SAVEPOINT financeos_history_checkpoint;");
    throw error;
  }
}
function validateHistoryPath(path: string, endpoint: string) {
  const prefix = "/api/v0/equity/history/" + endpoint;
  if (path === "/equity/history/" + endpoint + "?limit=50") return;
  if (path.startsWith(prefix + "?") && !/[#\r\n\\]/.test(path)) return;
  throw new RangeError("Trading 212 returned an invalid historical pagination path.");
}


function getHistorySyncState(key: string): string | null {
  const row = getDb()
    .prepare(
      "SELECT value FROM provider_sync_state WHERE provider = 'trading212' AND key = ?",
    )
    .get(key);
  return row?.value === null || row?.value === undefined
    ? null
    : String(row.value);
}

function setHistorySyncState(key: string, value: string) {
  getDb()
    .prepare(`
      INSERT INTO provider_sync_state(provider, key, value, updated_at)
      VALUES('trading212', ?, ?, ?)
      ON CONFLICT(provider, key) DO UPDATE SET
        value = excluded.value,
        updated_at = excluded.updated_at
    `)
    .run(key, value, new Date().toISOString());
}

function deleteHistorySyncState(key: string) {
  getDb()
    .prepare(
      "DELETE FROM provider_sync_state WHERE provider = 'trading212' AND key = ?",
    )
    .run(key);
}

function historyExternalKey(prefix: string, item: JsonObject): string {
  const nestedOrder = asObject(item.order);
  const nestedFill = asObject(item.fill);

  const rawId =
    prefix === "order"
      ? stringValue(
          nestedFill,
          ["id", "fillId"],
          stringValue(
            nestedOrder,
            ["fillId", "id"],
            stringValue(item, ["fillId", "id"], cryptoLike(item)),
          ),
        )
      : stringValue(
          item,
          ["id", "reference", "referenceId", "transactionId"],
          cryptoLike(item),
        );

  return `${prefix}:${rawId}`;
}

async function fetchPaginated(
  environment: string,
  credentials: Trading212Credentials,
  initialPath: string,
  stopWhenKnownPrefix: string,
  historyKey: string,
): Promise<HistoryFetchResult> {
  const endpoint = initialPath.split("?")[0].split("/").at(-1) || "";
  const prefix = "history_" + HISTORY_BACKFILL_VERSION + ":" + historyKey;
  const fullBackfillComplete = getHistorySyncState(prefix + ":complete") === "true";
  const savedCursor = getHistorySyncState(prefix + ":cursor");
  const recentCursor = getHistorySyncState(prefix + ":recent_cursor");
  const lastFullAuditMs = Date.parse(getHistorySyncState(prefix + ":full_audit_at") || "");
  const fullScanActive = !fullBackfillComplete || Boolean(savedCursor) ||
    !Number.isFinite(lastFullAuditMs) || Date.now() - lastFullAuditMs >= HISTORY_DEEP_AUDIT_INTERVAL_MS;
  const collected = await collectTrading212History({
    initialPath,
    historicalCursor: savedCursor,
    recentCursor,
    fullScan: fullScanActive,
    budget: HISTORY_PAGE_BUDGET,
    read: path => requestHistoryPage<unknown>(environment, credentials, path),
    validatePath: path => validateHistoryPath(path, endpoint),
    key: item => historyExternalKey(stopWhenKnownPrefix, item),
    known: item => Boolean(getDb()
      .prepare("SELECT 1 FROM transactions WHERE provider = 'trading212' AND external_id = ?")
      .get(historyExternalKey(stopWhenKnownPrefix, item))),
  });

  // Commit only after ingestion; replay on a failure is idempotent.
  return {
    items: collected.items,
    checkpoint: {
      key: historyKey,
      historicalTouched: collected.nextHistorical !== undefined,
      complete: collected.nextHistorical === null,
      cursor: collected.nextHistorical ?? null,
      completedAt: collected.nextHistorical === null ? new Date().toISOString() : null,
      recentCursor: collected.nextRecent,
    },
  };
}

/**
 * A transient CNB outage must not permanently remove a historic cash-flow
 * entry from CZK charts. Retry a bounded set of missing conversions on every
 * sync. No original amount, kind or provider payload is ever overwritten.
 */
async function repairHistoricalTrading212Fx(accountId: string) {
  const db = getDb();
  const where = "FROM transactions WHERE account_id = ? AND provider = 'trading212' " +
    "AND amount_czk IS NULL AND amount IS NOT NULL AND currency IS NOT NULL " +
    "AND COALESCE(category, '') <> 'trading212_order_review' " +
    "AND COALESCE(raw_json, '') NOT LIKE '%\"enrichmentOnly\":true%'";
  const count = Number(db.prepare("SELECT COUNT(*) AS count " + where)
    .get(accountId)?.count ?? 0);
  const batchLimit = 120;
  const previousOffset = Number(getHistorySyncState("fx_repair_offset_v1") || 0);
  const offset = count > 0 && Number.isSafeInteger(previousOffset) && previousOffset >= 0
    ? previousOffset % count : 0;
  const select = db.prepare(
    "SELECT id, amount, currency, occurred_at " + where +
    " ORDER BY occurred_at ASC, id ASC LIMIT ? OFFSET ?",
  );
  const missing = count ? [
    ...select.all(accountId, batchLimit, offset),
    ...(count > offset && count - offset < batchLimit
      ? select.all(accountId, batchLimit - (count - offset), 0) : []),
  ] : [];
  // Rotate across failed rows so one old missing FX rate cannot starve later payments.
  setHistorySyncState("fx_repair_offset_v1",
    String(count ? (offset + missing.length) % count : 0));
  const apply = db.prepare(
    "UPDATE transactions SET amount_czk = ? WHERE id = ? AND amount_czk IS NULL",
  );
  let resolved = 0;
  for (const row of missing) {
    const amount = Number(row.amount);
    if (!Number.isFinite(amount)) continue;
    const currency = String(row.currency || "").toUpperCase();
    const occurredAt = String(row.occurred_at || "");
    if (!currency || !Number.isFinite(Date.parse(occurredAt))) continue;
    const converted = await maybeToCzk(amount, currency, occurredAt);
    if (converted === null || !Number.isFinite(converted)) continue;
    apply.run(converted, String(row.id));
    resolved++;
  }
  return { attempted: missing.length, resolved, remainingInBatch: missing.length - resolved };
}

export async function validateTrading212(
  environment: string,
  credentials: Trading212Credentials,
) {
  return withProviderSyncLock("trading212", async () => {
    if (!credentials.apiKey.trim() || !credentials.apiSecret.trim()) {
      throw new Error("Trading 212 API key and secret are required.");
    }

    await request(
      environment,
      credentials,
      "/equity/account/summary",
    );
  });
}

export async function syncTrading212() {
  return withProviderSyncLock("trading212", async () => {
  const connection = getConnectionSecret<Trading212Credentials>("trading212");
  if (!connection) throw new Error("Trading 212 is not connected.");

  const { credentials, environment } = connection;

  const [
    summaryRaw,
    positionsRaw,
    instrumentsRaw,
    pendingOrdersResult,
    exchangesResult,
    piesResult,
  ] = await Promise.all([
    request<JsonObject>(environment, credentials, "/equity/account/summary"),
    request<unknown[]>(environment, credentials, "/equity/positions"),
    request<unknown[]>(environment, credentials, "/equity/metadata/instruments"),
    requestOptional<unknown[]>(environment, credentials, "/equity/orders"),
    requestOptional<unknown[]>(environment, credentials, "/equity/metadata/exchanges"),
    requestOptional<unknown[]>(environment, credentials, "/equity/pies"),
  ]);

  const apiReadCoverage = {
    accountSummary: { ok: true, count: 1 },
    positions: {
      ok: true,
      count: Array.isArray(positionsRaw) ? positionsRaw.length : 0,
    },
    instruments: {
      ok: true,
      count: Array.isArray(instrumentsRaw) ? instrumentsRaw.length : 0,
    },
    pendingOrders: pendingOrdersResult.ok
      ? {
          ok: true,
          count: Array.isArray(pendingOrdersResult.data)
            ? pendingOrdersResult.data.length
            : 0,
        }
      : { ok: false, error: pendingOrdersResult.error },
    exchanges: exchangesResult.ok
      ? {
          ok: true,
          count: Array.isArray(exchangesResult.data)
            ? exchangesResult.data.length
            : 0,
        }
      : { ok: false, error: exchangesResult.error },
    pies: piesResult.ok
      ? {
          ok: true,
          count: Array.isArray(piesResult.data) ? piesResult.data.length : 0,
          deprecatedApi: true,
        }
      : { ok: false, error: piesResult.error, deprecatedApi: true },
  };

  const metadataByTicker = new Map<string, JsonObject>();
  for (const rawInstrument of Array.isArray(instrumentsRaw) ? instrumentsRaw : []) {
    const metadata = asObject(rawInstrument);
    const ticker = stringValue(metadata, ["ticker"]);
    if (ticker) metadataByTicker.set(ticker, metadata);
  }

  const summary = assertTrading212AccountSummary(summaryRaw);
  const cash = asObject(summary.cash);
  const investments = asObject(summary.investments);
  const currency = stringValue(summary, ["currency"]).trim().toUpperCase();
  const externalAccountId = stringValue(summary, ["id"]).trim();

  const availableToTrade = numberValue(cash, ["availableToTrade"], 0);
  const pieCash = numberValue(cash, ["inPies"], 0);
  const reservedCash = numberValue(cash, ["reservedForOrders"], 0);
  const cashValue = availableToTrade + pieCash + reservedCash;
  const providerInvestmentsCurrentValue = numberValue(
    investments,
    ["currentValue"],
    0,
  );
  // Verify the ENTIRE Trading 212 snapshot before any account or holding
  // writes: a partial API response must never clear previously valid shares.
  const checkedPositions = assertTrading212PositionSnapshot(positionsRaw,{
    investmentsCurrentValue:providerInvestmentsCurrentValue,pieCash,
  });
  const totalValue = numberValue(summary, ["totalValue"], 0);
  const realizedPnl = numberValue(investments, ["realizedProfitLoss"], 0);
  const unrealizedPnl = numberValue(investments, ["unrealizedProfitLoss"], 0);

  const fx = (value: number) => toCzk(value, currency);
  const [
    cashValueCzk,
    totalValueCzk,
    realizedPnlCzk,
    unrealizedPnlCzk,
  ] = await Promise.all([
    fx(cashValue),
    fx(totalValue),
    fx(realizedPnl),
    fx(unrealizedPnl),
  ]);

  // Complete all remote conversions before opening a database savepoint.
  // A later FX error must not leave new account totals beside old holdings.
  const preparedHoldings: Array<{
    asset: AssetInput;
    holding: Omit<HoldingInput, "accountId" | "assetId">;
  }> = [];
  for (const rawPosition of checkedPositions) {
    const position = asObject(rawPosition);
    const instrument = asObject(position.instrument);
    const ticker = stringValue(instrument, ["ticker"], stringValue(position, ["ticker"]));
    // Missing identifiers are rejected by the preflight above, never skipped.
    if (!ticker) throw new RangeError("Trading 212: pozice bez tickeru.");

    const metadata = metadataByTicker.get(ticker) ?? instrument;
    const instrumentCurrency = stringValue(
      metadata,
      ["currencyCode", "currency"],
      stringValue(instrument, ["currency", "currencyCode"], currency),
    ).toUpperCase();
    const quantity = numberValue(position, ["quantity"]);
    const averagePrice = numberValue(position, ["averagePricePaid"], 0);
    const currentPrice = numberValue(position, ["currentPrice"], 0);
    const valuation = trading212PositionValuation(position,instrumentCurrency);
    const marketValue = valuation.marketValue;
    const pnl = trading212PositionUnrealizedPnl(position,valuation);
    const [marketValueCzk, pnlCzk] = await Promise.all([
      toCzk(marketValue,valuation.currency),
      pnl === null ? Promise.resolve(null) : toCzk(pnl,valuation.currency),
    ]);

    const identity = canonicalSecurityIdentity(
      ticker,
      stringValue(metadata, ["isin"]),
      stringValue(metadata, ["shortName"]),
    );
    const asset: AssetInput = {
      provider: "trading212",
      externalId: ticker,
      symbol: identity.canonicalSymbol,
      name: stringValue(metadata, ["name", "shortName"], identity.canonicalSymbol),
      assetClass: mapAssetClass(stringValue(metadata, ["type"], "OTHER")),
      currency: instrumentCurrency,
      canonicalKey: identity.canonicalKey,
      isin: identity.isin,
      listingSymbol: identity.listingSymbol,
      raw: {
        ...metadata,
        financeOsIdentity: identity,
      },
    };

    preparedHoldings.push({ asset, holding: {
      quantity,
      averagePrice,
      currentPrice,
      currency: valuation.currency,
      marketValue,
      marketValueCzk,
      unrealizedPnl: pnl,
      unrealizedPnlCzk: pnlCzk,
      raw: position,
    }});
  }

  const positionsMarketValue = preparedHoldings.reduce(
    (sum, entry) => sum + entry.holding.marketValue,
    0,
  );
  const positionsMarketValueCzk = preparedHoldings.reduce(
    (sum, entry) => sum + entry.holding.marketValueCzk,
    0,
  );
  const unclassifiedValue =
    totalValue - positionsMarketValue - cashValue;
  const unclassifiedValueCzk =
    totalValueCzk - positionsMarketValueCzk - cashValueCzk;
  const tolerance = 0.05;
  const reconciliationStatus =
    Math.abs(unclassifiedValueCzk) <= tolerance ? "reconciled" : "warning";
  const pieIncludedInInvestments =
    Math.abs(
      providerInvestmentsCurrentValue - positionsMarketValue - pieCash,
    ) <= tolerance;

  const accountIdValue = commitTrading212LedgerBatch(getDb(), () => {
    const accountIdValue = upsertAccount({
    provider: "trading212",
    externalId: externalAccountId,
    name: environment === "demo" ? "Trading 212 Demo" : "Trading 212",
    type: "brokerage",
    currency,
    cashValue,
    investedValue: positionsMarketValue,
    totalValue,
    realizedPnl,
    unrealizedPnl,
    realizedPnlStatus: "available",
    unrealizedPnlStatus: "available",
    cashValueCzk,
    investedValueCzk: positionsMarketValueCzk,
    totalValueCzk,
    realizedPnlCzk,
    unrealizedPnlCzk,
    unclassifiedValue:
      Math.abs(unclassifiedValue) <= tolerance ? 0 : unclassifiedValue,
    unclassifiedValueCzk:
      Math.abs(unclassifiedValueCzk) <= tolerance ? 0 : unclassifiedValueCzk,
    reconciliationDifference:
      Math.abs(unclassifiedValueCzk) <= tolerance ? 0 : unclassifiedValueCzk,
    reconciliationStatus,
    raw: {
      ...summary,
      financeOsApiReadCoverage: apiReadCoverage,
      financeOsReconciliation: {
        positionsMarketValue,
        knownCash: {
          availableToTrade,
          inPies: pieCash,
          reservedForOrders: reservedCash,
          total: cashValue,
        },
        providerInvestmentsCurrentValue,
        pieIncludedInInvestments,
        unclassifiedValue,
        totalValue,
      },
    },
    });
    const holdings = preparedHoldings.map(({asset,holding}) => ({
      ...holding,
      accountId: accountIdValue,
      assetId: upsertAsset(asset),
    }));
    replaceHoldings(accountIdValue, holdings);
    return accountIdValue;
  });


  const [orderFetch, dividendFetch, cashFetch] = await Promise.all([
    fetchPaginated(
      environment,
      credentials,
      "/equity/history/orders?limit=50",
      "order",
      "orders",
    ),
    fetchPaginated(
      environment,
      credentials,
      "/equity/history/dividends?limit=50",
      "dividend",
      "dividends",
    ),
    fetchPaginated(
      environment,
      credentials,
      "/equity/history/transactions?limit=50",
      "cash",
      "cash",
    ),
  ]);

  const orders = orderFetch.items;
  const dividends = dividendFetch.items;
  const cashTransactions = cashFetch.items;

  type PreparedHistoryEntry={
    asset:Parameters<typeof upsertAsset>[0]|null;
    transaction:Parameters<typeof upsertTransaction>[0];
    review?:boolean;
  };
  const preparedOrders:PreparedHistoryEntry[]=[];
  for (const item of orders) {
    const nestedOrder = asObject(item.order);
    const nestedFill = asObject(item.fill);
    const order = Object.keys(nestedOrder).length ? nestedOrder : item;
    const fill = Object.keys(nestedFill).length ? nestedFill : item;
    const walletImpact = asObject(fill.walletImpact);
    const reviewOrder = isExplicitNonTrade(nestedFill.type);

    const externalId = historyExternalKey("order", item);
    const rawQuantity = numberValue(
      fill,
      ["quantity"],
      numberValue(
        order,
        ["filledQuantity", "quantity", "orderedQuantity"],
        numberValue(item, ["filledQuantity", "orderedQuantity", "quantity"]),
      ),
    );
    const explicitSide = stringValue(order, ["side"], stringValue(item, ["side"])).toUpperCase();
    const side =
      explicitSide ||
      (rawQuantity < 0 ? "SELL" : "BUY");
    const status = stringValue(order, ["status"], stringValue(item, ["status"])).toUpperCase();
    if (!reviewOrder && status && !["FILLED", "PARTIALLY_FILLED"].includes(status)) continue;

    const instrument = asObject(order.instrument);
    const ticker = stringValue(
      order,
      ["ticker"],
      stringValue(item, ["ticker"], stringValue(instrument, ["ticker"])),
    );
    const metadata = ticker ? metadataByTicker.get(ticker) ?? instrument : instrument;
    const instrumentCurrency = stringValue(
      metadata,
      ["currencyCode", "currency"],
      stringValue(instrument, ["currency"], currency),
    ).toUpperCase();
    const walletCurrency = stringValue(
      walletImpact,
      ["currency"],
      stringValue(order, ["currency"], currency),
    ).toUpperCase();

    const quantity = Math.abs(rawQuantity);
    const price = numberValue(
      fill,
      ["price"],
      numberValue(item, ["fillPrice", "price"], numberValue(order, ["price"])),
    );
    const walletNetValue = numberValue(walletImpact, ["netValue"], Number.NaN);
    const filledValue = numberValue(
      order,
      ["filledValue", "value"],
      numberValue(item, ["filledValue", "value"]),
    );
    const hasWalletValue = Number.isFinite(walletNetValue) && walletNetValue !== 0;
    const absoluteAmount = hasWalletValue
      ? Math.abs(walletNetValue)
      : filledValue
        ? Math.abs(filledValue)
        : Math.abs(quantity * price);
    const amountCurrency = hasWalletValue
      ? walletCurrency
      : filledValue
        ? stringValue(order, ["currency"], currency).toUpperCase()
        : instrumentCurrency;
    const signedAmount =
      side === "SELL" ? Math.abs(absoluteAmount) : -Math.abs(absoluteAmount);

    const occurredAt = stringValue(
      fill,
      ["filledAt"],
      stringValue(
        item,
        ["dateExecuted", "dateModified", "dateCreated", "filledAt", "createdAt"],
        stringValue(order, ["createdAt"], ""),
      ),
    );
    if (!occurredAt || !Number.isFinite(Date.parse(occurredAt))) {
      throw new Error("Trading 212 historical order has no valid date; cursor not advanced.");
    }

    let asset:PreparedHistoryEntry['asset']=null;
    if (ticker) {
      const identity = canonicalSecurityIdentity(
        ticker,
        stringValue(metadata, ["isin"]),
        stringValue(metadata, ["shortName"]),
      );
      asset = {
        provider: "trading212",
        externalId: ticker,
        symbol: identity.canonicalSymbol,
        name: stringValue(metadata, ["name", "shortName"], identity.canonicalSymbol),
        assetClass: mapAssetClass(stringValue(metadata, ["type"], "OTHER")),
        currency: instrumentCurrency,
        canonicalKey: identity.canonicalKey,
        isin: identity.isin,
        listingSymbol: identity.listingSymbol,
        raw: { ...metadata, financeOsIdentity: identity },
      };
    }

    if (reviewOrder) {
      // Preserve source data, but do not infer cash sign or share delta from order side.
      // Native zero is a storage placeholder (amount NOT NULL); CZK stays unknown.
      preparedOrders.push({asset,review:true,transaction:{
        provider:"trading212",accountId:accountIdValue,externalId,kind:"adjustment",
        occurredAt,currency:walletCurrency,amount:0,amountCzk:null,
        quantity:null,price:null,fee:null,category:ORDER_REVIEW_CATEGORY,flowScope:"unclassified",
        note:"Corporate action / nontrade fill – review",raw:item,
      }});
      continue;
    }
    preparedOrders.push({asset,transaction:{
      provider: "trading212",
      accountId: accountIdValue,
      externalId,
      kind: side === "SELL" ? "sell" : "buy",
      occurredAt,
      currency: amountCurrency,
      amount: signedAmount,
      amountCzk: await maybeToCzk(signedAmount, amountCurrency, occurredAt),
      quantity,
      price,
      fee: 0,
      raw: item,
    }});
  }

  commitTrading212LedgerBatch(getDb(),()=>{
    for(const entry of preparedOrders){
      const assetId=entry.asset?upsertAsset(entry.asset):null;
      upsertTransaction({...entry.transaction,assetId});
      if(entry.review)invalidateTrading212OrderHistory(getDb(),accountIdValue);
    }
    saveHistoryCheckpoint(orderFetch.checkpoint);
  });

  const preparedDividends:PreparedHistoryEntry[]=[];
  for (const dividend of dividends) {
    const id = stringValue(
      dividend,
      ["id", "reference", "referenceId"],
      cryptoLike(dividend),
    );
    const ticker = stringValue(dividend, ["ticker"]);
    const dividendCurrency = stringValue(
      dividend,
      ["currency", "currencyCode"],
      currency,
    ).toUpperCase();
    const amount = numberValue(
      dividend,
      ["amount", "netAmount", "amountInAccountCurrency", "grossAmount"],
      Number.NaN,
    );
    if (!Number.isFinite(amount)) {
      throw new Error("Trading 212 historical distribution has no valid amount; cursor not advanced.");
    }
    const occurredAt = stringValue(
      dividend,
      ["paidOn", "paidAt", "date", "createdAt"],
      "",
    );
    if (!occurredAt || !Number.isFinite(Date.parse(occurredAt))) {
      throw new Error("Trading 212 historical dividend has no valid date; cursor not advanced.");
    }

    let asset:PreparedHistoryEntry['asset']=null;
    if (ticker) {
      const metadata = metadataByTicker.get(ticker) ?? {};
      const identity = canonicalSecurityIdentity(
        ticker,
        stringValue(metadata, ["isin"]),
        stringValue(metadata, ["shortName"]),
      );
      asset = {
        provider: "trading212",
        externalId: ticker,
        symbol: identity.canonicalSymbol,
        name: stringValue(metadata, ["name", "shortName"], identity.canonicalSymbol),
        assetClass: mapAssetClass(stringValue(metadata, ["type"], "OTHER")),
        currency: stringValue(metadata, ["currencyCode", "currency"], dividendCurrency).toUpperCase(),
        canonicalKey: identity.canonicalKey,
        isin: identity.isin,
        listingSymbol: identity.listingSymbol,
        raw: { ...metadata, financeOsIdentity: identity },
      };
    }

    preparedDividends.push({asset,transaction:{
      provider: "trading212",
      accountId: accountIdValue,
      externalId: `dividend:${id}`,
      ...classifyTrading212Distribution(dividend.type),
      occurredAt,
      currency: dividendCurrency,
      amount,
      amountCzk: await maybeToCzk(amount, dividendCurrency, occurredAt),
      note: ticker ? `Distribution · ${ticker}` : "Distribution",
      raw: dividend,
    }});
  }

  commitTrading212LedgerBatch(getDb(),()=>{
    for(const entry of preparedDividends){
      const assetId=entry.asset?upsertAsset(entry.asset):null;
      upsertTransaction({...entry.transaction,assetId});
    }
    repairTrading212HistoryEvents(getDb(),accountIdValue);
    saveHistoryCheckpoint(dividendFetch.checkpoint);
  });

  // Prepare the full cash batch without writing ledger rows. A malformed
  // late page or FX failure must not persist a valid prefix.
  const preparedCash:Parameters<typeof upsertTransaction>[0][]=[];
  for (const transaction of cashTransactions) {
    const id = stringValue(
      transaction,
      ["id", "reference", "referenceId", "transactionId"],
      cryptoLike(transaction),
    );
    const type = stringValue(transaction, ["type", "transactionType"], "adjustment")
      .toLowerCase();
    const txCurrency = stringValue(
      transaction,
      ["currency", "currencyCode"],
      currency,
    ).toUpperCase();
    const amount = numberValue(
      transaction,
      ["amount", "amountInAccountCurrency", "value"],
      Number.NaN,
    );
    if (!Number.isFinite(amount)) {
      throw new Error("Trading 212 historical cash movement has no valid amount; cursor not advanced.");
    }
    const occurredAt = stringValue(
      transaction,
      ["dateTime", "date", "createdAt", "timestamp"],
      "",
    );
    if (!occurredAt || !Number.isFinite(Date.parse(occurredAt))) {
      throw new Error("Trading 212 historical cash movement has no valid date; cursor not advanced.");
    }

    preparedCash.push({
      provider: "trading212",
      accountId: accountIdValue,
      externalId: `cash:${id}`,
      kind: mapCashKind(type),
      occurredAt,
      currency: txCurrency,
      amount,
      amountCzk: await maybeToCzk(amount, txCurrency, occurredAt),
      note: stringValue(transaction, ["reference", "description"], type),
      category: mapCashCategory(type),
      flowScope: mapCashFlowScope(type),
      raw: transaction,
    });
  }

  // No await inside this savepoint: rows, semantics and the matching
  // pagination checkpoint become visible together, or not at all.
  const cashDb=getDb();
  commitTrading212LedgerBatch(cashDb,()=>{
    const readExisting=cashDb.prepare(
      "SELECT raw_json FROM transactions WHERE provider = 'trading212' AND external_id = ?",
    );
    for(const entry of preparedCash){
      // Check at commit time, so richer CSV classifications survive audits.
      const enriched=readExisting.get(entry.externalId);
      if(String(enriched?.raw_json||"").includes('"financeOsCardExport"'))continue;
      upsertTransaction(entry);
    }
    saveHistoryCheckpoint(cashFetch.checkpoint);
    repairTrading212CashSemantics(cashDb);
  });

  const cardSync = await syncTrading212CardHistory({
    environment,
    credentials,
    accountId: accountIdValue,
    accountCurrency: currency,
  });

  const fxRepair = await repairHistoricalTrading212Fx(accountIdValue);
  const cardDetected = hasTrading212CardEvidence();
  if (
    cardDetected &&
    unclassifiedValue >= -tolerance &&
    unclassifiedValueCzk >= -tolerance
  ) {
    const spendingPotValue =
      Math.abs(unclassifiedValue) <= tolerance ? 0 : unclassifiedValue;
    const spendingPotValueCzk =
      Math.abs(unclassifiedValueCzk) <= tolerance ? 0 : unclassifiedValueCzk;
    const reconciledCashValue = cashValue + spendingPotValue;
    const reconciledCashValueCzk = cashValueCzk + spendingPotValueCzk;

    upsertAccount({
      provider: "trading212",
      externalId: externalAccountId,
      name: environment === "demo" ? "Trading 212 Demo" : "Trading 212",
      type: "brokerage",
      currency,
      cashValue: reconciledCashValue,
      investedValue: positionsMarketValue,
      totalValue,
      realizedPnl,
      unrealizedPnl,
      realizedPnlStatus: "available",
      unrealizedPnlStatus: "available",
      cashValueCzk: reconciledCashValueCzk,
      investedValueCzk: positionsMarketValueCzk,
      totalValueCzk,
      realizedPnlCzk,
      unrealizedPnlCzk,
      unclassifiedValue: 0,
      unclassifiedValueCzk: 0,
      reconciliationDifference: 0,
      reconciliationStatus: "reconciled",
      raw: {
        ...summary,
        financeOsApiReadCoverage: apiReadCoverage,
        financeOsReconciliation: {
          positionsMarketValue,
          knownCash: {
            availableToTrade,
            inPies: pieCash,
            reservedForOrders: reservedCash,
            total: cashValue,
          },
          providerInvestmentsCurrentValue,
          pieIncludedInInvestments,
          spendingPot: {
            value: spendingPotValue,
            valueCzk: spendingPotValueCzk,
            source: "provider_total_residual",
            confidence: "confirmed_by_card_history",
          },
          unclassifiedValue: 0,
          totalValue,
        },
      },
    });

    // Older builds stored the same Spending Pot as an extra account, which
    // double-counts it because Trading 212 totalValue already includes it.
    getDb()
      .prepare(
        "DELETE FROM accounts WHERE provider = 'trading212' " +
          "AND external_id = 'spending-pot:manual'",
      )
      .run();
  }

  recordSnapshot(accountIdValue);

  let dailyHistory:
    | Awaited<ReturnType<typeof syncTrading212DailyHistory>>
    | { error: string };
  try {
    dailyHistory = await syncTrading212DailyHistory(accountIdValue);
  } catch (error) {
    // Historical market-data reconstruction is best-effort and must never
    // turn a successful provider sync into a failed live-account sync.
    dailyHistory = {
      error: publicSyncError(error),
    };
  }

  return {
    accountId: accountIdValue,
    holdings: preparedHoldings.length,
    orders: orders.length,
    dividends: dividends.length,
    cashTransactions: cashTransactions.length,
    apiReadCoverage,
    cardSync,
    fxRepair,
    cardDetected,
    historyBackfill: {
      ordersComplete:
        getHistorySyncState("history_v3:orders:complete") === "true" &&
        !getHistorySyncState("history_v3:orders:cursor") &&
        !getHistorySyncState("history_v3:orders:recent_cursor"),
      dividendsComplete:
        getHistorySyncState("history_v3:dividends:complete") === "true" &&
        !getHistorySyncState("history_v3:dividends:cursor") &&
        !getHistorySyncState("history_v3:dividends:recent_cursor"),
      cashComplete:
        getHistorySyncState("history_v3:cash:complete") === "true" &&
        !getHistorySyncState("history_v3:cash:cursor") &&
        !getHistorySyncState("history_v3:cash:recent_cursor"),
    },
    dailyHistory,
  };
  });
}

function mapCashKind(type: string): TransactionKind {
  if (type.includes("deposit")) return "deposit";
  if (type.includes("withdraw")) return "withdrawal";
  if (type.includes("interest")) return "interest";
  if (type.includes("fee")) return "fee";
  if (type.includes("transfer")) return "transfer";
  return "adjustment";
}

function mapCashFlowScope(
  type: string,
): "external" | "internal" | "unclassified" | "not_applicable" {
  // The public transactions endpoint is intentionally superficial. WITHDRAW
  // represents money leaving the Invest account, including 212 Card spending,
  // which is an external outflow for performance. DEPOSIT is ambiguous because
  // card cashback is also surfaced as a generic deposit; the richer CSV export
  // resolves deposits into Deposit vs Spending cashback.
  if (type.includes("deposit")) return "unclassified";
  if (type.includes("withdraw")) return "external";
  if (type.includes("transfer")) return "internal";
  return "not_applicable";
}

function mapCashCategory(type: string) {
  if (type.includes("withdraw")) return "cash_out_external";
  if (type.includes("deposit")) return "cash_in_unclassified";
  if (type.includes("transfer")) return "internal_transfer";
  return type || null;
}

function cryptoLike(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString("base64url").slice(0, 64);
}

export const TRADING212_PROVIDER: ProviderId = "trading212";
