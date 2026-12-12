import { parseKrakenExtendedBalances, readKrakenTickerPrice, requireFiniteKrakenValuation, validateKrakenTrade } from "@/lib/shared/kraken-snapshot-guard.mjs";
import { commitKrakenSync } from "@/lib/server/kraken-sync-commit";
import { publicSyncError } from "@/lib/server/public-sync-error";
import {collectKrakenHistory, requiresKrakenDeepAudit, KRAKEN_HISTORY_AUDIT_VERSION} from "@/lib/shared/kraken-history-pagination";
import {storeKrakenTradeLegs} from "@/lib/server/kraken-trade-ledger";
import {createKrakenPairResolver,normalizeKrakenAssetCode} from "@/lib/shared/kraken-pair-resolution";
import crypto from "node:crypto";
import { prepareKrakenHistory, unavailableKrakenHistory, writeKrakenHistory } from "@/lib/server/kraken-daily-history";
import { getCzkRates, maybeToCzk, toCzk } from "@/lib/server/fx";
import {
  accountId,
  assetId,
  getConnectionSecret,
  recordSnapshot,
  replaceHoldings,
  upsertAccount,
  upsertAsset,
  upsertTransaction,
} from "@/lib/server/repository";
import type { TransactionKind } from "@/lib/domain";
import {
  canonicalCryptoIdentity,
  quantitiesApproximatelyEqual,
} from "@/lib/shared/finance-normalization.mjs";
import { getDb } from "@/lib/server/db";
import { withProviderSyncLock } from "@/lib/server/provider-sync-lock";

type JsonObject = Record<string, unknown>;

export interface KrakenCredentials {
  apiKey: string;
  apiSecret: string;
}

let nonceCounter = 0;
const privateQueues = new Map<string, Promise<void>>();
let assetPairsCache:
  | { fetchedAt: number; pairs: Record<string, JsonObject> }
  | null = null;

function asObject(value: unknown): JsonObject {
  return value && typeof value === "object" ? (value as JsonObject) : {};
}

function numberValue(value: unknown, fallback = 0): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

function stringValue(value: unknown, fallback = ""): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return fallback;
}

function nextNonce(): string {
  const now = Date.now() * 1000;
  nonceCounter = Math.max(nonceCounter + 1, now);
  return String(nonceCounter);
}

function sign(path: string, body: URLSearchParams, secret: string): string {
  const encoded = body.toString();
  const nonce = body.get("nonce") ?? "";
  const hash = crypto
    .createHash("sha256")
    .update(nonce + encoded)
    .digest();
  const message = Buffer.concat([Buffer.from(path, "utf8"), hash]);
  return crypto
    .createHmac("sha512", Buffer.from(secret, "base64"))
    .update(message)
    .digest("base64");
}

async function privateRequest<T>(
  path: string,
  credentials: KrakenCredentials,
  params: Record<string, string | number | boolean | undefined> = {},
): Promise<T> {
  const queueKey = credentials.apiKey;
  const previous = privateQueues.get(queueKey) ?? Promise.resolve();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const queued = previous.catch(() => undefined).then(() => gate);
  privateQueues.set(queueKey, queued);

  await previous.catch(() => undefined);

  try {
    const body = new URLSearchParams();
    body.set("nonce", nextNonce());

    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined) body.set(key, String(value));
    }

    const response = await fetch(`https://api.kraken.com${path}`, {
      method: "POST",
      headers: {
        "API-Key": credentials.apiKey,
        "API-Sign": sign(path, body, credentials.apiSecret),
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
      },
      body,
      cache: "no-store",
    });

    const json = (await response.json()) as {
      error?: unknown[];
      result?: T;
    };

    if (!response.ok) {
      throw new Error(`Kraken request failed with HTTP ${response.status}.`);
    }

    const errors = Array.isArray(json.error)
      ? json.error.map(String).filter(Boolean)
      : [];
    if (errors.length) {
      throw new Error("Kraken returned an API error.");
    }

    return json.result as T;
  } finally {
    release();
    if (privateQueues.get(queueKey) === queued) {
      privateQueues.delete(queueKey);
    }
  }
}

async function fundingRequest<T>(
  path: string,
  credentials: KrakenCredentials,
  params: Record<string, string | number | boolean | undefined> = {},
): Promise<T> {
  const queueKey = credentials.apiKey;
  const previous = privateQueues.get(queueKey) ?? Promise.resolve();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const queued = previous.catch(() => undefined).then(() => gate);
  privateQueues.set(queueKey, queued);

  await previous.catch(() => undefined);

  try {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined) query.set(key, String(value));
    }

    const queryString = query.toString();
    const signedPath = queryString ? path + "?" + queryString : path;
    const nonce = nextNonce();
    const bodyBytes = Buffer.alloc(0);
    const digest = crypto
      .createHash("sha256")
      .update(Buffer.concat([Buffer.from(nonce, "utf8"), bodyBytes]))
      .digest();
    const signature = crypto
      .createHmac("sha512", Buffer.from(credentials.apiSecret, "base64"))
      .update(
        Buffer.concat([Buffer.from(signedPath, "utf8"), digest]),
      )
      .digest("base64");

    const response = await fetch("https://api.kraken.com" + signedPath, {
      method: "GET",
      headers: {
        "API-Key": credentials.apiKey,
        "API-Sign": signature,
        "API-Nonce": nonce,
        Accept: "application/json",
      },
      cache: "no-store",
    });

    const json = (await response.json()) as T & {
      error?: unknown;
      errors?: unknown;
    };
    if (!response.ok) {
      throw new Error(
        "Kraken Funding request failed with HTTP " + response.status + ".",
      );
    }
    return json;
  } finally {
    release();
    if (privateQueues.get(queueKey) === queued) {
      privateQueues.delete(queueKey);
    }
  }
}

type KrakenFundingBetaAudit = {
  rows: JsonObject[];
  pages: number;
  error: string | null;
};

async function fetchFundingBetaHistory(
  credentials: KrakenCredentials,
  direction: "deposit" | "withdrawal",
): Promise<KrakenFundingBetaAudit> {
  const rows: JsonObject[] = [];
  let cursor = "";
  let pages = 0;

  try {
    while (true) {
      const path =
        direction === "deposit"
          ? "/funding/v1/deposits"
          : "/funding/v1/withdrawals";
      const response = await fundingRequest<JsonObject>(
        path,
        credentials,
        cursor ? { cursor } : { limit: 500 },
      );
      pages += 1;
      const list =
        direction === "deposit"
          ? response.deposits
          : response.withdrawals;
      if (Array.isArray(list)) {
        rows.push(...list.map((item) => asObject(item)));
      }
      const next = stringValue(response.next_cursor);
      if (!next || next === cursor) break;
      cursor = next;
    }

    return { rows, pages, error: null };
  } catch (error) {
    return {
      rows,
      pages,
      error: publicSyncError(error),
    };
  }
}

async function publicRequest<T>(path: string): Promise<T> {
  const response = await fetch(`https://api.kraken.com${path}`, {
    cache: "no-store",
  });
  const json = (await response.json()) as { error?: unknown[]; result?: T };
  const errors = Array.isArray(json.error) ? json.error.map(String).filter(Boolean) : [];
  if (!response.ok || errors.length) {
    throw new Error(
      errors.length
        ? "Kraken returned an API error."
        : `Kraken public request failed with HTTP ${response.status}.`,
    );
  }
  return json.result as T;
}

function normalizeAssetCode(asset: string): string {
  return normalizeKrakenAssetCode(asset);
}

function isFiat(asset: string) {
  return ["CZK", "EUR", "USD", "GBP", "JPY", "CHF", "CAD", "AUD"].includes(
    normalizeAssetCode(asset),
  );
}

function safeKrakenKeyDiagnostics(keyInfo: JsonObject) {
  const permissions = Array.isArray(keyInfo.permissions)
    ? keyInfo.permissions.map(String)
    : [];
  const epochOrNull = (value: unknown) => {
    const raw = stringValue(value);
    const seconds = Number(raw);
    return raw && raw !== "0" && Number.isFinite(seconds)
      ? new Date(seconds * 1000).toISOString()
      : null;
  };

  return {
    name: stringValue(keyInfo.apiKeyName) || null,
    permissions,
    validUntil: epochOrNull(keyInfo.validUntil),
    queryFrom: epochOrNull(keyInfo.queryFrom),
    queryTo: epochOrNull(keyInfo.queryTo),
    createdAt: epochOrNull(keyInfo.createdTime),
    modifiedAt: epochOrNull(keyInfo.modifiedTime),
    lastUsedAt: epochOrNull(keyInfo.lastUsed),
    ipAllowlistCount: Array.isArray(keyInfo.ipAllowlist)
      ? keyInfo.ipAllowlist.length
      : 0,
    hasHistoryRestriction:
      (Boolean(stringValue(keyInfo.queryFrom)) &&
        stringValue(keyInfo.queryFrom) !== "0") ||
      (Boolean(stringValue(keyInfo.queryTo)) &&
        stringValue(keyInfo.queryTo) !== "0"),
    hasExpiry:
      Boolean(stringValue(keyInfo.validUntil)) &&
      stringValue(keyInfo.validUntil) !== "0",
    exportDataEnabled: permissions.includes("export-data"),
    marginQueryEnabled: permissions.includes("query-open-trades"),
  };
}

async function fetchEarnAllocations(credentials: KrakenCredentials) {
  try {
    const result = await privateRequest<JsonObject>(
      "/0/private/Earn/Allocations",
      credentials,
      {
        converted_asset: "CZK",
        hide_zero_allocations: true,
      },
    );
    const items = Array.isArray(result.items) ? result.items : [];
    return {
      available: true,
      convertedAsset: stringValue(result.converted_asset, "CZK"),
      totalAllocatedCzk: numberValue(result.total_allocated),
      totalRewardedCzk: numberValue(result.total_rewarded),
      activeStrategies: items.length,
      items: items.map((value) => {
        const item = asObject(value);
        const allocated = asObject(item.amount_allocated);
        const total = asObject(allocated.total);
        const rewarded = asObject(item.total_rewarded);
        const bonding = asObject(allocated.bonding);
        const unbonding = asObject(allocated.unbonding);
        const exitQueue = asObject(allocated.exit_queue);
        return {
          strategyId: stringValue(item.strategy_id),
          asset: normalizeAssetCode(stringValue(item.native_asset)),
          allocatedNative: numberValue(total.native),
          allocatedCzk: numberValue(total.converted),
          rewardedNative: numberValue(rewarded.native),
          rewardedCzk: numberValue(rewarded.converted),
          bondingNative: numberValue(bonding.native),
          unbondingNative: numberValue(unbonding.native),
          exitQueueNative: numberValue(exitQueue.native),
        };
      }),
      error: null as string | null,
    };
  } catch (error) {
    return {
      available: false,
      convertedAsset: "CZK",
      totalAllocatedCzk: 0,
      totalRewardedCzk: 0,
      activeStrategies: 0,
      items: [] as Array<Record<string, unknown>>,
      error: publicSyncError(error),
    };
  }
}

async function fetchMarginStatus(
  credentials: KrakenCredentials,
  enabled: boolean,
) {
  if (!enabled) {
    return {
      queryEnabled: false,
      openPositions: 0,
      error: null as string | null,
    };
  }

  try {
    const positions = await privateRequest<JsonObject>(
      "/0/private/OpenPositions",
      credentials,
      { docalcs: true },
    );
    return {
      queryEnabled: true,
      openPositions: Object.keys(positions).length,
      error: null as string | null,
    };
  } catch (error) {
    return {
      queryEnabled: true,
      openPositions: 0,
      error: publicSyncError(error),
    };
  }
}

async function getAssetPairs(): Promise<Record<string, JsonObject>> {
  if (assetPairsCache && Date.now() - assetPairsCache.fetchedAt < 60 * 60 * 1000) {
    return assetPairsCache.pairs;
  }

  const pairs = await publicRequest<Record<string, JsonObject>>(
    "/0/public/AssetPairs",
  );
  assetPairsCache = { fetchedAt: Date.now(), pairs };
  return pairs;
}

function pairForAsset(
  rawAsset: string,
  pairs: Record<string, JsonObject>,
): { requestPair: string; quote: string; base: string } | null {
  const target = normalizeAssetCode(rawAsset);

  for (const quote of ["EUR", "USD"]) {
    for (const [key, value] of Object.entries(pairs)) {
      const pair = asObject(value);
      const baseCode = normalizeAssetCode(stringValue(pair.base));
      const quoteCode = normalizeAssetCode(stringValue(pair.quote));
      if (baseCode !== target || quoteCode !== quote) continue;

      const requestPair =
        stringValue(pair.altname) ||
        stringValue(pair.wsname) ||
        key;
      return { requestPair, quote, base: baseCode };
    }
  }

  return null;
}

async function priceAssetInCzk(
  rawAsset: string,
  quantity: number,
  pairs: Record<string, JsonObject>,
): Promise<{
  price: number | null;
  valueQuote: number;
  valueCzk: number;
  quote: string | null;
}> {
  const normalized = normalizeAssetCode(rawAsset);

  if (isFiat(normalized)) {
    return {
      price: 1,
      valueQuote: quantity,
      valueCzk: requireFiniteKrakenValuation(await toCzk(quantity, normalized)),
      quote: normalized,
    };
  }

  const pair = pairForAsset(rawAsset, pairs);
  if (!pair) {
    throw Error("Kraken cannot value an asset without a supported market pair; previous snapshot retained.");
  }

  const tickerResult = await publicRequest<Record<string, JsonObject>>(
    `/0/public/Ticker?pair=${encodeURIComponent(pair.requestPair)}`,
  );
  const price = readKrakenTickerPrice(tickerResult);
  const quoteValue = requireFiniteKrakenValuation(quantity * price);

  return {
    price,
    valueQuote: quoteValue,
    valueCzk: requireFiniteKrakenValuation(await toCzk(quoteValue, pair.quote)),
    quote: pair.quote,
  };
}

export async function validateKraken(credentials: KrakenCredentials) {
  return withProviderSyncLock("kraken", async () => {
    if (!credentials.apiKey.trim() || !credentials.apiSecret.trim()) {
      throw new Error("Kraken API key and private key are required.");
    }

    const keyInfo = await privateRequest<JsonObject>(
      "/0/private/GetApiKeyInfo",
      credentials,
    );
    const permissions = Array.isArray(keyInfo.permissions)
      ? keyInfo.permissions.map(String)
      : [];

    const required = ["query-funds", "query-closed-trades", "query-ledger"];
    const missing = required.filter(
      (permission) => !permissions.includes(permission),
    );
    if (missing.length) {
      throw new Error(
        "Kraken API key is missing required read-only permissions. Enable Query Funds, Query Closed Trades and Query Ledger.",
      );
    }

    const allowed = new Set([
      "query-funds",
      "query-open-trades",
      "query-closed-trades",
      "query-ledger",
      "export-data",
    ]);
    const unsafe = permissions.filter((permission) => !allowed.has(permission));
    if (unsafe.length) {
      throw new Error(
        "Kraken API key has permissions FinanceOS does not accept. Create a dedicated read-only key.",
      );
    }

    await privateRequest("/0/private/BalanceEx", credentials);
    await privateRequest("/0/private/TradesHistory", credentials, { with_cursor: true, limit: 50 });
    await privateRequest("/0/private/Ledgers", credentials, { with_cursor: true });
    // Earn uses the same Query Funds permission. It is product-dependent, so
    // validation does not fail if the endpoint is unavailable for an account.
    await fetchEarnAllocations(credentials);
    return safeKrakenKeyDiagnostics(keyInfo);
  });
}

function pageAlreadyImported(
  providerPrefix: "trade" | "ledger",
  entries: Array<[string, JsonObject]>,
): boolean {
  if (!entries.length) return false;
  const statement = getDb().prepare(
    "SELECT 1 FROM transactions WHERE provider = 'kraken' AND external_id = ?",
  );
  const tradeLedger=getDb().prepare("SELECT 1 FROM kraken_trade_ledger WHERE ledger_id=? AND account_id IN (SELECT id FROM accounts WHERE provider='kraken' AND external_id='spot')");
  return entries.every(([id,row]) => providerPrefix==="ledger"&&row.type==="trade"
    ?Boolean(tradeLedger.get(id)):Boolean(statement.get(`${providerPrefix}:${id}`)),
  );
}

type KrakenHistoryFetch = {
  entries: Array<[string, JsonObject]>;
  pagesScanned: number;
  providerCount: number | null;
  receivedCount: number;
  complete: boolean;
};

async function fetchAllTrades(
  credentials: KrakenCredentials,
  options: { stopAtKnownPage: boolean },
): Promise<KrakenHistoryFetch> {
  return collectKrakenHistory({
    field:"trades",stopAtKnownPage:options.stopAtKnownPage,
    read:cursor=>privateRequest<JsonObject>("/0/private/TradesHistory",credentials,{with_cursor:true,limit:50,cursor:cursor??undefined}),
    known:entries=>pageAlreadyImported("trade",entries),
  });
}

async function fetchAllLedgers(
  credentials: KrakenCredentials,
  options: { stopAtKnownPage: boolean },
): Promise<KrakenHistoryFetch> {
  return collectKrakenHistory({
    field:"ledger",stopAtKnownPage:options.stopAtKnownPage,
    read:cursor=>privateRequest<JsonObject>("/0/private/Ledgers",credentials,{with_cursor:true,cursor:cursor??undefined,type:"all"}),
    known:entries=>pageAlreadyImported("ledger",entries),
  });
}

function ledgerKind(type: string, currency: string): TransactionKind {
  switch (type) {
    case "deposit":
      return isFiat(currency) ? "deposit" : "transfer";
    case "withdrawal":
      return isFiat(currency) ? "withdrawal" : "transfer";
    case "transfer":
    case "hybridearndeposit":
    case "hybridearnwithdrawal":
      return "transfer";
    case "dividend":
      return "dividend";
    case "staking":
    case "credit":
    case "reward":
      return "interest";
    default:
      return "adjustment";
  }
}

function ledgerFlowScope(
  type: string,
  currency: string,
): "external" | "internal" | "unclassified" | "not_applicable" {
  if ((type === "deposit" || type === "withdrawal") && isFiat(currency)) {
    return "external";
  }
  if ((type === "deposit" || type === "withdrawal") && !isFiat(currency)) {
    return "unclassified";
  }
  if (
    type === "transfer" ||
    type === "hybridearndeposit" ||
    type === "hybridearnwithdrawal"
  ) {
    return "internal";
  }
  return "not_applicable";
}

function ledgerCategory(type: string, currency: string, subtype: string) {
  if (type === "withdrawal" && !isFiat(currency)) {
    return "wallet_transfer_out_unclassified";
  }
  if (type === "deposit" && !isFiat(currency)) {
    return "wallet_transfer_in_unclassified";
  }
  if (
    type === "transfer" ||
    type === "hybridearndeposit" ||
    type === "hybridearnwithdrawal"
  ) {
    return subtype
      ? "kraken_internal_" + subtype
      : "kraken_internal_" + type;
  }
  if (type === "reward") {
    return subtype ? "kraken_reward_" + subtype : "kraken_reward";
  }
  return subtype || null;
}

interface KrakenFundingStatus {
  asset?: string;
  refid?: string;
  txid?: string | null;
  info?: string;
  amount?: string;
  fee?: string;
  time?: number;
  status?: string;
  method?: string;
  network?: string;
  originators?: unknown[];
}

async function fetchRecentLegacyFundingStatuses(
  credentials: KrakenCredentials,
  direction: "deposit" | "withdrawal",
): Promise<{
  rows: KrakenFundingStatus[];
  error: string | null;
}> {
  try {
    const path =
      direction === "deposit"
        ? "/0/private/DepositStatus"
        : "/0/private/WithdrawStatus";
    const result = await privateRequest<unknown>(
      path,
      credentials,
      { cursor: true },
    );
    if (Array.isArray(result)) {
      return {
        rows: result.map((item) => asObject(item) as KrakenFundingStatus),
        error: null,
      };
    }
    const object = asObject(result);
    const list =
      direction === "deposit" ? object.deposits : object.withdrawals;
    return {
      rows: Array.isArray(list)
        ? list.map((item) => asObject(item) as KrakenFundingStatus)
        : [],
      error: null,
    };
  } catch (error) {
    // These are deprecated Kraken funding endpoints. They remain a best-effort
    // enrichment fallback while the ledger remains the accounting source of
    // truth. Failing enrichment must never erase or invent cash flow.
    return {
      rows: [],
      error: publicSyncError(error),
    };
  }
}

function enrichKrakenWalletTransfers(
  deposits: KrakenFundingStatus[],
  withdrawals: KrakenFundingStatus[],
  betaDeposits: JsonObject[],
  betaWithdrawals: JsonObject[],
) {
  const db = getDb();
  const depositByRef = new Map(
    deposits
      .filter((item) => item.refid)
      .map((item) => [String(item.refid), item]),
  );
  const withdrawalByRef = new Map(
    withdrawals
      .filter((item) => item.refid)
      .map((item) => [String(item.refid), item]),
  );
  const betaDepositByRef = new Map(
    betaDeposits
      .map((item) => [stringValue(item.deposit_id), item] as const)
      .filter(([id]) => Boolean(id)),
  );
  const betaWithdrawalByRef = new Map(
    betaWithdrawals
      .map((item) => [stringValue(item.withdrawal_id), item] as const)
      .filter(([id]) => Boolean(id)),
  );

  const rows = db
    .prepare(
      "SELECT id, category, counterparty_ref, raw_json FROM transactions " +
        "WHERE provider = 'kraken' AND category IN (" +
        "'wallet_transfer_in_unclassified', 'wallet_transfer_out_unclassified')",
    )
    .all();

  const update = db.prepare(
    "UPDATE transactions SET counterparty_ref = ?, source_label = ?, raw_json = ? WHERE id = ?",
  );

  for (const row of rows) {
    let raw: JsonObject = {};
    try {
      raw = row.raw_json ? asObject(JSON.parse(String(row.raw_json))) : {};
    } catch {
      raw = {};
    }

    const refid = stringValue(raw.refid);
    const direction = String(row.category).includes("_in_")
      ? "deposit"
      : "withdrawal";
    const status =
      direction === "deposit"
        ? depositByRef.get(refid)
        : withdrawalByRef.get(refid);
    const betaStatus =
      direction === "deposit"
        ? betaDepositByRef.get(refid)
        : betaWithdrawalByRef.get(refid);
    if (!status && !betaStatus) continue;

    const address = status ? stringValue(status.info) : "";
    const txid = status?.txid ? String(status.txid) : "";
    const originators =
      status && Array.isArray(status.originators)
        ? status.originators.map(String).filter(Boolean)
        : [];
    const counterparty =
      address ||
      originators[0] ||
      txid ||
      stringValue(row.counterparty_ref) ||
      null;
    const sourceLabel = status
      ? [status.network, status.method]
          .filter(Boolean)
          .map(String)
          .join(" · ")
      : "";

    update.run(
      counterparty,
      sourceLabel ||
        (direction === "deposit"
          ? "Kraken Funding Beta deposit"
          : "Kraken Funding Beta withdrawal"),
      JSON.stringify({
        ...raw,
        [direction === "deposit"
          ? "financeOsDepositStatus"
          : "financeOsWithdrawalStatus"]: status ?? null,
        financeOsFundingBeta: betaStatus ?? null,
        financeOsFundingTxid: txid || null,
        financeOsFundingAddress: address || null,
        financeOsFundingOriginators: originators,
      }),
      String(row.id),
    );
  }
}

function reclassifyLegacyKrakenWalletFlows() {
  const db = getDb();
  const rows = db
    .prepare(
      "SELECT id, kind, currency, note, category, flow_scope, counterparty_ref, raw_json " +
        "FROM transactions " +
        "WHERE provider = 'kraken' AND external_id LIKE 'ledger:%'",
    )
    .all();
  const update = db.prepare(
    "UPDATE transactions SET kind = ?, flow_scope = ?, category = ? WHERE id = ?",
  );

  for (const row of rows) {
    let raw: JsonObject = {};
    try {
      raw = row.raw_json ? asObject(JSON.parse(String(row.raw_json))) : {};
    } catch {
      raw = {};
    }

    const currentCategory = String(row.category || "");
    const currentCounterparty = String(row.counterparty_ref || "");
    const phantomMatch = asObject(raw.financeOsPhantomMatch);
    const ownedWalletLink =
      currentCategory === "wallet_transfer_out_owned" ||
      currentCategory === "wallet_transfer_in_owned" ||
      currentCounterparty.startsWith("phantom:") ||
      Boolean(phantomMatch.address);

    if (ownedWalletLink) {
      const direction =
        currentCategory.includes("_in_") ||
        stringValue(raw.type).toLowerCase() === "deposit"
          ? "in"
          : "out";
      update.run(
        "transfer",
        "internal",
        direction === "in"
          ? "wallet_transfer_in_owned"
          : "wallet_transfer_out_owned",
        String(row.id),
      );
      continue;
    }

    const type = stringValue(raw.type, String(row.kind)).toLowerCase();
    const subtype = stringValue(raw.subtype);
    const currency = String(row.currency);
    update.run(
      ledgerKind(type, currency),
      ledgerFlowScope(type, currency),
      ledgerCategory(type, currency, subtype),
      String(row.id),
    );
  }
}


function repairLegacyKrakenLedgerQuantities() {
  const db = getDb();
  const rows = db
    .prepare(
      "SELECT id, raw_json FROM transactions " +
        "WHERE provider = 'kraken' AND external_id LIKE 'ledger:%'",
    )
    .all();
  const update = db.prepare(
    "UPDATE transactions SET quantity = ? WHERE id = ?",
  );

  for (const row of rows) {
    try {
      const raw = asObject(JSON.parse(String(row.raw_json || "{}")));
      const amount = numberValue(raw.amount, 0);
      const fee = Math.abs(numberValue(raw.fee, 0));
      update.run(amount - fee, String(row.id));
    } catch {
      // Keep the stored quantity if the provider audit payload is unavailable.
    }
  }
}

type KrakenLot = {
  quantity: number;
  costCzk: number | null;
};

function consumeLots(
  lots: KrakenLot[],
  requestedQuantity: number,
) {
  let remaining = Math.max(0, requestedQuantity);
  let knownCost = 0;
  let complete = true;

  while (remaining > 1e-12 && lots.length) {
    const lot = lots[0];
    const take = Math.min(remaining, lot.quantity);
    if (lot.costCzk === null) {
      complete = false;
    } else if (lot.quantity > 0) {
      knownCost += lot.costCzk * (take / lot.quantity);
    }

    if (lot.costCzk !== null && lot.quantity > 0) {
      lot.costCzk -= lot.costCzk * (take / lot.quantity);
    }
    lot.quantity -= take;
    remaining -= take;

    if (lot.quantity <= 1e-12) lots.shift();
  }

  if (remaining > 1e-10) complete = false;
  return { complete, costCzk: complete ? knownCost : null };
}

function rebuildKrakenTransferBookValuesAndCostBasis() {
  const db = getDb();
  const rows = db
    .prepare(
      "SELECT t.id, t.kind, t.occurred_at, t.amount, t.amount_czk, " +
        "t.quantity, t.fee, t.category, t.flow_scope, t.transfer_value_czk, a.symbol " +
        "FROM transactions t LEFT JOIN assets a ON a.id = t.asset_id " +
        "WHERE t.provider = 'kraken' AND t.asset_id IS NOT NULL " +
        "ORDER BY t.occurred_at ASC, t.id ASC",
    )
    .all();

  const unresolvedPairHistory = Number(db.prepare("SELECT COUNT(*) AS n FROM transactions WHERE provider='kraken' AND category='kraken_trade_pair_review'").get()?.n ?? 0);
  const lotsBySymbol = new Map<string, KrakenLot[]>();
  const transferUpdate = db.prepare(
    "UPDATE transactions SET transfer_value_czk = ? WHERE id = ?",
  );
  const realizedBySymbol = new Map<string, number>();
  const incompleteSymbols = new Set<string>();

  const lotsFor = (symbol: string) => {
    const existing = lotsBySymbol.get(symbol);
    if (existing) return existing;
    const created: KrakenLot[] = [];
    lotsBySymbol.set(symbol, created);
    return created;
  };

  for (const row of rows) {
    const symbol = String(row.symbol || "").toUpperCase();
    if (!symbol || isFiat(symbol)) continue;

    const kind = String(row.kind);
    const category = String(row.category || "");
    const quantity = numberValue(row.quantity, 0);
    const amountCzk =
      row.amount_czk === null || row.amount_czk === undefined
        ? null
        : numberValue(row.amount_czk, 0);
    const amountNative = Math.abs(numberValue(row.amount, 0));
    const feeNative = Math.abs(numberValue(row.fee, 0));
    const historicalFx =
      amountCzk !== null && amountNative > 0
        ? Math.abs(amountCzk) / amountNative
        : null;
    const feeCzk =
      historicalFx === null ? 0 : feeNative * historicalFx;
    const lots = lotsFor(symbol);

    if (kind === "buy" && quantity > 0 && amountCzk === null) {
      lots.push({quantity,costCzk:null});
      incompleteSymbols.add(symbol);
      continue;
    }
    if (kind === "buy" && quantity > 0 && amountCzk !== null) {
      lots.push({
        quantity: Math.abs(quantity),
        costCzk: Math.abs(amountCzk) + feeCzk,
      });
      continue;
    }

    if (kind === "sell" && quantity > 0) {
      const consumed = consumeLots(lots, Math.abs(quantity));
      if (consumed.costCzk === null || amountCzk === null) {
        incompleteSymbols.add(symbol);
      } else {
        realizedBySymbol.set(
          symbol,
          (realizedBySymbol.get(symbol) ?? 0) +
            Math.max(0, Math.abs(amountCzk) - feeCzk) -
            consumed.costCzk,
        );
      }
      continue;
    }

    if (
      kind === "transfer" &&
      category.startsWith("wallet_transfer_out_") &&
      quantity < 0
    ) {
      // Kraken stores the full balance delta (amount - fee) as quantity.
      // Only the signed withdrawal amount reaches the destination wallet.
      const balanceQuantity = Math.abs(quantity);
      const destinationQuantity = -numberValue(row.amount, Number.NaN);
      const withdrawalFee = numberValue(row.fee, Number.NaN);
      const validSplit =
        Number.isFinite(destinationQuantity) && destinationQuantity > 0 &&
        Number.isFinite(withdrawalFee) && withdrawalFee >= 0 &&
        destinationQuantity <= balanceQuantity &&
        quantitiesApproximatelyEqual(balanceQuantity, destinationQuantity + withdrawalFee);
      if (!validSplit) {
        // Still remove the observed balance delta from FIFO. An inconsistent
        // split cannot establish transferred basis or leave lots available twice.
        consumeLots(lots, balanceQuantity);
        incompleteSymbols.add(symbol);
        transferUpdate.run(null, String(row.id));
        continue;
      }

      // Consume the destination and fee separately, in that order. They can
      // cross differently priced FIFO lots, so prorating their combined cost
      // would attribute part of the fee's basis to the received tokens.
      const delivered = consumeLots(lots, destinationQuantity);
      const feeConsumed = consumeLots(lots, balanceQuantity - destinationQuantity);
      if (delivered.costCzk === null || feeConsumed.costCzk === null) {
        incompleteSymbols.add(symbol);
      }
      transferUpdate.run(
        delivered.costCzk === null || unresolvedPairHistory>0 || incompleteSymbols.has(symbol) ? null : -delivered.costCzk,
        String(row.id),
      );
      continue;
    }

    if (
      kind === "transfer" &&
      category.startsWith("wallet_transfer_in_") &&
      quantity > 0
    ) {
      // An internal label or a previously mirrored aggregate is not lot provenance.
      // Keep old recorded transfer values for audit, but never consume them as basis.
      lots.push({quantity,costCzk:null});
      incompleteSymbols.add(symbol);
      continue;
    }

    if (
      (kind === "interest" || kind === "adjustment") &&
      quantity > 0
    ) {
      lots.push({ quantity, costCzk: null });
      incompleteSymbols.add(symbol);
      continue;
    }

    // Kraken-internal allocation/staking bucket moves do not cross the
    // economic asset boundary and therefore must not create or consume lots.
    if (kind === "transfer" && category.startsWith("kraken_internal_")) {
      continue;
    }
  }

  const holdings = db
    .prepare(
      "SELECT h.id, h.quantity, h.market_value_czk, a.symbol " +
        "FROM holdings h JOIN assets a ON a.id = h.asset_id " +
        "JOIN accounts ac ON ac.id = h.account_id " +
        "WHERE ac.provider = 'kraken' AND a.asset_class = 'crypto'",
    )
    .all();

  const holdingUpdate = db.prepare(
    "UPDATE holdings SET average_price = ?, unrealized_pnl_czk = ?, raw_json = ? " +
      "WHERE id = ?",
  );

  const holdingQuantityBySymbol = new Map<string, number>();
  for (const holding of holdings) {
    const symbol = String(holding.symbol).toUpperCase();
    holdingQuantityBySymbol.set(
      symbol,
      (holdingQuantityBySymbol.get(symbol) ?? 0) +
        Math.max(0, numberValue(holding.quantity, 0)),
    );
  }

  let unrealizedKnownTotal = 0;
  let allHoldingsComplete = unresolvedPairHistory === 0;

  for (const holding of holdings) {
    const symbol = String(holding.symbol).toUpperCase();
    const lots = lotsBySymbol.get(symbol) ?? [];
    const remainingQuantity = lots.reduce(
      (sum, lot) => sum + Math.max(0, lot.quantity),
      0,
    );
    const expectedQuantity = holdingQuantityBySymbol.get(symbol) ?? 0;
    const quantityCoverageComplete = quantitiesApproximatelyEqual(
      remainingQuantity,
      expectedQuantity,
    );
    if (!quantityCoverageComplete) incompleteSymbols.add(symbol);

    const complete =
      unresolvedPairHistory === 0 && !incompleteSymbols.has(symbol) &&
      quantityCoverageComplete &&
      lots.every((lot) => lot.costCzk !== null);
    const totalCost = complete
      ? lots.reduce((sum, lot) => sum + (lot.costCzk ?? 0), 0)
      : null;
    const averagePrice =
      complete && remainingQuantity > 1e-12 && totalCost !== null
        ? totalCost / remainingQuantity
        : null;
    const holdingQuantity = Math.max(0, numberValue(holding.quantity, 0));
    const allocatedCost =
      averagePrice === null ? null : averagePrice * holdingQuantity;
    const unrealized =
      allocatedCost === null
        ? null
        : numberValue(holding.market_value_czk, 0) - allocatedCost;

    if (unrealized === null || !complete) {
      allHoldingsComplete = false;
    } else {
      unrealizedKnownTotal += unrealized;
    }

    holdingUpdate.run(
      averagePrice,
      unrealized,
      JSON.stringify({
        costBasisStatus: complete ? "complete" : "incomplete",
        canonicalSymbol: symbol,
        reconstructedFromLedger: true,
      }),
      String(holding.id),
    );
  }

  const realizedComplete = unresolvedPairHistory === 0 && incompleteSymbols.size === 0;
  const realizedTotal = [...realizedBySymbol.values()].reduce(
    (sum, value) => sum + value,
    0,
  );

  const account = db
    .prepare("SELECT id, raw_json FROM accounts WHERE provider = 'kraken' LIMIT 1")
    .get();
  if (account) {
    let raw: JsonObject = {};
    try {
      raw = account.raw_json ? asObject(JSON.parse(String(account.raw_json))) : {};
    } catch {
      raw = {};
    }
    db.prepare(
      "UPDATE accounts SET raw_json = ?, realized_pnl_czk = ?, realized_pnl_status = ?, " +
        "unrealized_pnl_czk = ?, unrealized_pnl_status = ? WHERE id = ?",
    ).run(
      JSON.stringify({
        ...raw,
        costBasisStatus:
          realizedComplete && allHoldingsComplete ? "complete" : "partial",
        unresolvedTradePairCount: unresolvedPairHistory,
        incompleteCostBasisSymbols: [...incompleteSymbols].sort(),
        reconstructedRealizedPnlCzk: realizedComplete ? realizedTotal : null,
        reconstructedUnrealizedPnlCzk: allHoldingsComplete
          ? unrealizedKnownTotal
          : null,
      }),
      realizedComplete ? realizedTotal : 0,
      realizedComplete ? "available" : "partial",
      allHoldingsComplete ? unrealizedKnownTotal : 0,
      allHoldingsComplete ? "available" : "partial",
      String(account.id),
    );
  }
}

export async function syncKraken() {
  return withProviderSyncLock("kraken", async () => {
    const connection = getConnectionSecret<KrakenCredentials>("kraken");
    if (!connection) throw new Error("Kraken is not connected.");

    const { credentials } = connection;
    const previousAccount = getDb()
      .prepare(
        "SELECT raw_json FROM accounts WHERE provider = 'kraken' LIMIT 1",
      )
      .get();
    let previousRaw: JsonObject = {};
    try {
      previousRaw = previousAccount?.raw_json
        ? asObject(JSON.parse(String(previousAccount.raw_json)))
        : {};
    } catch {
      previousRaw = {};
    }
    const previousHistory = asObject(asObject(previousRaw.financeOsKrakenV2).dailyHistory);
    const deepAudit = requiresKrakenDeepAudit(asObject(previousRaw.financeOsKrakenV2)) ||
      previousHistory.status !== "ready";

    // Private requests are intentionally sequential. Kraken nonces are scoped
    // to the API key, so parallel requests can arrive out of order even if
    // locally generated nonce values are unique.
    const keyInfo = await privateRequest<JsonObject>(
      "/0/private/GetApiKeyInfo",
      credentials,
    );
    const keyDiagnostics = safeKrakenKeyDiagnostics(keyInfo);
    const rawExtendedBalances = await privateRequest<Record<string, unknown>>(
      "/0/private/BalanceEx",
      credentials,
    );
    const extendedBalances = parseKrakenExtendedBalances(rawExtendedBalances);
    const pairs = await getAssetPairs();
    const earn = await fetchEarnAllocations(credentials);
    const margin = await fetchMarginStatus(
      credentials,
      keyDiagnostics.marginQueryEnabled,
    );
    const tradeHistory = await fetchAllTrades(credentials, {
      stopAtKnownPage: !deepAudit,
    });
    const ledgerHistory = await fetchAllLedgers(credentials, {
      stopAtKnownPage: !deepAudit,
    });
    const trades = tradeHistory.entries;
    const ledgers = ledgerHistory.entries;
    for (const [, trade] of trades) validateKrakenTrade(trade);
    // Do not turn malformed nontrade ledger values into zero or epoch 1970,
    // or stamp a successful full audit after silently losing a movement.
    for(const [,ledger] of ledgers){
      if(ledger.type==="trade")continue; // retained separately as raw evidence
      const amount=numberValue(ledger.amount,NaN),fee=numberValue(ledger.fee,NaN),time=numberValue(ledger.time,NaN);
      if(!Number.isFinite(amount)||!Number.isFinite(fee)||fee<0||
        !Number.isFinite(time)||time<=0||!Number.isFinite(new Date(time*1000).getTime())||
        typeof ledger.type!=="string"||!ledger.type.trim()||typeof ledger.asset!=="string"||!ledger.asset.trim())
        throw Error("Kraken ledger contains an invalid amount, fee, timestamp or asset; audit not completed.");
    }
    const fundingBetaDeposits = await fetchFundingBetaHistory(
      credentials,
      "deposit",
    );
    const fundingBetaWithdrawals = await fetchFundingBetaHistory(
      credentials,
      "withdrawal",
    );
    const depositStatuses = await fetchRecentLegacyFundingStatuses(
      credentials,
      "deposit",
    );
    const withdrawalStatuses = await fetchRecentLegacyFundingStatuses(
      credentials,
      "withdrawal",
    );

  const accountExternalId = "spot";
  let cashValueCzk = 0;
  let investedValueCzk = 0;
  const preparedHoldings: Array<{
    rawAsset: string;
    normalized: string;
    quantity: number;
    availableQuantity: number;
    heldTradeQuantity: number;
    balanceBucket: string;
    currentPrice: number | null;
    quote: string;
    valueQuote: number;
    valueCzk: number;
  }> = [];

  for (const [rawAsset, extended] of extendedBalances.entries()) {
    const quantity = extended.balance;
    if (!quantity) continue;

    const normalized = normalizeAssetCode(rawAsset);
    const priced = await priceAssetInCzk(rawAsset, quantity, pairs);
    if (isFiat(normalized)) cashValueCzk += priced.valueCzk;
    else investedValueCzk += priced.valueCzk;

    preparedHoldings.push({
      rawAsset,
      normalized,
      quantity,
      availableQuantity: extended.available,
      heldTradeQuantity: extended.holdTrade,
      balanceBucket: extended.bucket,
      currentPrice: priced.price,
      quote: priced.quote || normalized,
      valueQuote: priced.valueQuote,
      valueCzk: priced.valueCzk,
    });
  }

  const totalValueCzk = requireFiniteKrakenValuation(cashValueCzk + investedValueCzk);
  const resolveTradePair = createKrakenPairResolver(pairs);
  const tradeValuesCzk = new Map<string, number | null>();
  const ledgerValuesCzk = new Map<string, number | null>();
  // Resolve all asynchronous historical FX before opening the write boundary.
  for (const [tradeId, trade] of trades) {
    const resolved = resolveTradePair(stringValue(trade.pair));
    let value: number | null = null;
    if (resolved.status === "resolved") {
      const quote = normalizeAssetCode(resolved.quoteRaw);
      const cost = numberValue(trade.cost);
      const signedCost = trade.type === "buy" ? -Math.abs(cost) : Math.abs(cost);
      if (isFiat(quote)) value = await maybeToCzk(signedCost, quote, new Date(numberValue(trade.time) * 1000).toISOString());
    }
    tradeValuesCzk.set(tradeId, value === null ? null : requireFiniteKrakenValuation(value));
  }
  for (const [ledgerId, ledger] of ledgers) {
    if (ledger.type === "trade") continue;
    const currency = normalizeAssetCode(stringValue(ledger.asset));
    const value = isFiat(currency)
      ? await maybeToCzk(numberValue(ledger.amount), currency, new Date(numberValue(ledger.time) * 1000).toISOString())
      : null;
    ledgerValuesCzk.set(ledgerId, value === null ? null : requireFiniteKrakenValuation(value));
  }

  // A full scan establishes the initial ledger. Subsequent incremental syncs
  // merge by ledger ID and must reconcile all native balances again.
  const dailyHistory = await prepareKrakenHistory(getDb(), {
    account: accountId("kraken", accountExternalId),
    today: new Date().toISOString().slice(0, 10),
    completeScan: ledgerHistory.complete,
    unrestricted: !keyDiagnostics.hasHistoryRestriction &&
      (ledgerHistory.complete || (!deepAudit && previousHistory.status === "ready")),
    spot: !margin.openPositions && ![...extendedBalances.values()].some(b => b.creditUsed !== 0),
    incoming: ledgers,
    balances: extendedBalances,
    offset: numberValue(previousHistory.nextOffset),
    rates: getCzkRates,
    market: asset => {
      const code = normalizeAssetCode(asset);
      for (const quote of ["EUR", "USD"]) {
        const match = Object.entries(pairs).filter(([pair, meta]) =>
          /^[A-Z0-9]+$/.test(pair) && normalizeAssetCode(stringValue(meta.base)) === code &&
          normalizeAssetCode(stringValue(meta.quote)) === quote);
        if (match.length === 1) return { pair: match[0][0], quote };
      }
      return null;
    },
    candles: async pair => {
      if (process.env.FINANCEOS_EXTERNAL_PRICE_FETCH === "off") return null;
      const response = await fetch("https://api.kraken.com/0/public/OHLC?interval=1440&pair=" + encodeURIComponent(pair),
        { cache: "no-store", signal: AbortSignal.timeout(6000) });
      if (!response.ok) return null;
      const payload = await response.json() as {error?: unknown[]; result?: unknown};
      return Array.isArray(payload.error) && !payload.error.length ? payload.result : null;
    },
  }).catch(() => unavailableKrakenHistory());

  return commitKrakenSync(getDb(), () => {
  const accountIdValue = upsertAccount({
    provider: "kraken",
    externalId: accountExternalId,
    name: "Kraken",
    type: "crypto",
    currency: "CZK",
    cashValue: cashValueCzk,
    investedValue: investedValueCzk,
    totalValue: totalValueCzk,
    realizedPnl: 0,
    unrealizedPnl: 0,
    realizedPnlStatus: "unavailable",
    unrealizedPnlStatus: "unavailable",
    cashValueCzk,
    investedValueCzk,
    totalValueCzk,
    realizedPnlCzk: 0,
    unrealizedPnlCzk: 0,
    raw: {
      balances: Object.fromEntries(
        [...extendedBalances.entries()].map(([asset, value]) => [
          asset,
          {
            balance: value.balance,
            holdTrade: value.holdTrade,
            credit: value.credit,
            creditUsed: value.creditUsed,
            available: value.available,
            bucket: value.bucket,
          },
        ]),
      ),
      financeOsKrakenV2: {
        balanceSource: "BalanceEx",
        dailyHistory: dailyHistory.report,
        key: keyDiagnostics,
        earn,
        margin,
        funding: {
          betaDepositRows: fundingBetaDeposits.rows.length,
          betaWithdrawalRows: fundingBetaWithdrawals.rows.length,
          betaDepositPages: fundingBetaDeposits.pages,
          betaWithdrawalPages: fundingBetaWithdrawals.pages,
          betaDepositError: fundingBetaDeposits.error,
          betaWithdrawalError: fundingBetaWithdrawals.error,
          legacyDepositStatusRows: depositStatuses.rows.length,
          legacyWithdrawalStatusRows: withdrawalStatuses.rows.length,
          legacyDepositStatusError: depositStatuses.error,
          legacyWithdrawalStatusError: withdrawalStatuses.error,
          api:
            fundingBetaDeposits.error || fundingBetaWithdrawals.error
              ? "funding_beta_with_legacy_fallback"
              : "funding_beta",
        },
        historyAudit: {
          mode: deepAudit ? "full" : "incremental",
          trades: {
            pagesScanned: tradeHistory.pagesScanned,
            providerCount: tradeHistory.providerCount,
            receivedCount: tradeHistory.receivedCount,
            complete: tradeHistory.complete,
          },
          ledgers: {
            pagesScanned: ledgerHistory.pagesScanned,
            providerCount: ledgerHistory.providerCount,
            receivedCount: ledgerHistory.receivedCount,
            complete: ledgerHistory.complete,
          },
        },
        lastDeepAuditAt: deepAudit ? null : stringValue(asObject(previousRaw.financeOsKrakenV2).lastDeepAuditAt) || null,
        lastDeepAuditVersion: deepAudit ? null : numberValue(asObject(previousRaw.financeOsKrakenV2).lastDeepAuditVersion),
      },
    },
  });

  const holdings = [];
  for (const item of preparedHoldings) {
    const identity = canonicalCryptoIdentity(item.normalized, item.rawAsset);
    const assetIdValue = upsertAsset({
      provider: "kraken",
      externalId: item.rawAsset,
      symbol: item.normalized,
      name: item.normalized,
      assetClass: isFiat(item.normalized) ? "cash" : "crypto",
      currency: item.quote,
      canonicalKey: isFiat(item.normalized)
        ? "currency:" + item.normalized
        : identity.canonicalKey,
      listingSymbol: identity.listingSymbol,
      raw: { rawAsset: item.rawAsset, financeOsIdentity: identity },
    });

    holdings.push({
      accountId: accountIdValue,
      assetId: assetIdValue,
      quantity: item.quantity,
      averagePrice: null,
      currentPrice: item.currentPrice,
      currency: item.quote,
      marketValue: item.valueQuote,
      marketValueCzk: item.valueCzk,
      unrealizedPnl: null,
      unrealizedPnlCzk: null,
      raw: {
        rawAsset: item.rawAsset,
        financeOsKrakenBalance: {
          bucket: item.balanceBucket,
          totalQuantity: item.quantity,
          availableQuantity: item.availableQuantity,
          heldTradeQuantity: item.heldTradeQuantity,
        },
      },
    });
  }
  replaceHoldings(accountIdValue, holdings);

  let unresolvedTradePairs=0;
  for (const [tradeId, trade] of trades) {
    const pairKey = stringValue(trade.pair);
    const resolved=resolveTradePair(pairKey);
    if(resolved.status!=="resolved"){
      // Keep the source ID and payload so a later deep audit can retry.
      // No fictitious asset or USD conversion. Unknown native currency is explicit.
      const seconds=numberValue(trade.time,NaN);
      const timestamp=new Date(seconds*1000);
      if(!Number.isFinite(timestamp.getTime())||seconds<=0)throw Error("Kraken trade has no valid timestamp.");
      upsertTransaction({
        provider:"kraken",accountId:accountIdValue,externalId:`trade:${tradeId}`,
        kind:"adjustment",occurredAt:timestamp.toISOString(),currency:"UNKNOWN",
        amount:0,amountCzk:null,assetId:null,quantity:null,price:null,fee:null,
        category:"kraken_trade_pair_review",flowScope:"unclassified",
        note:"Unresolved Kraken pair ("+resolved.status+"): "+pairKey,raw:trade,
      });
      unresolvedTradePairs++;
      continue;
    }
    const pairMeta=resolved.metadata;
    const baseRaw=resolved.baseRaw;
    const quoteRaw=resolved.quoteRaw;
    const base = normalizeAssetCode(baseRaw);
    const quote = normalizeAssetCode(quoteRaw);
    const kind = stringValue(trade.type).toLowerCase() === "sell" ? "sell" : "buy";
    const cost = numberValue(trade.cost, 0);
    const signedCost = kind === "buy" ? -Math.abs(cost) : Math.abs(cost);
    const volume = numberValue(trade.vol, 0);
    const occurredAt = new Date(numberValue(trade.time) * 1000).toISOString();

    let assetIdValue = assetId("kraken", baseRaw);
    const identity = canonicalCryptoIdentity(base, baseRaw);
    assetIdValue = upsertAsset({
      provider: "kraken",
      externalId: baseRaw,
      symbol: base,
      name: base,
      assetClass: isFiat(base) ? "cash" : "crypto",
      currency: quote,
      canonicalKey: identity.canonicalKey,
      listingSymbol: identity.listingSymbol,
      raw: { ...pairMeta, financeOsIdentity: identity },
    });

    upsertTransaction({
      provider: "kraken",
      accountId: accountIdValue,
      externalId: `trade:${tradeId}`,
      kind,
      occurredAt,
      currency: quote,
      amount: signedCost,
      amountCzk: tradeValuesCzk.get(tradeId) ?? null,
      assetId: assetIdValue,
      quantity: volume,
      price: numberValue(trade.price, volume ? cost / volume : 0),
      fee: numberValue(trade.fee, 0),
      note: pairKey,
      raw: trade,
    });
  }

  const tradeLedgerEntriesStored=storeKrakenTradeLegs(getDb(),accountIdValue,ledgers);
  for (const [ledgerId, ledger] of ledgers) {
    const type = stringValue(ledger.type).toLowerCase();
    if (type === "trade") continue;

    const rawAsset = stringValue(ledger.asset, "UNKNOWN");
    const currency = normalizeAssetCode(rawAsset);
    const amount = numberValue(ledger.amount, 0);
    const ledgerFee = Math.abs(numberValue(ledger.fee, 0));
    const balanceDelta = amount - ledgerFee;
    const occurredAt = new Date(numberValue(ledger.time) * 1000).toISOString();

    // Historical crypto movements remain unpriced until historical evidence exists.
    const amountCzk = ledgerValuesCzk.get(ledgerId) ?? null;

    const identity = canonicalCryptoIdentity(currency, rawAsset);
    const assetIdValue = upsertAsset({
      provider: "kraken",
      externalId: rawAsset,
      symbol: identity.canonicalSymbol,
      name: identity.canonicalSymbol,
      assetClass: isFiat(currency) ? "cash" : "crypto",
      currency,
      canonicalKey: isFiat(currency)
        ? "currency:" + identity.canonicalSymbol
        : identity.canonicalKey,
      listingSymbol: identity.listingSymbol,
      raw: { rawAsset, financeOsIdentity: identity },
    });

    upsertTransaction({
      provider: "kraken",
      accountId: accountIdValue,
      externalId: `ledger:${ledgerId}`,
      kind: ledgerKind(type, currency),
      occurredAt,
      currency,
      amount,
      amountCzk,
      assetId: assetIdValue,
      quantity: balanceDelta,
      fee: ledgerFee,
      note: [type, stringValue(ledger.subtype)].filter(Boolean).join(" · "),
      category: ledgerCategory(type, currency, stringValue(ledger.subtype)),
      flowScope: ledgerFlowScope(type, currency),
      raw: ledger,
    });
  }

    reclassifyLegacyKrakenWalletFlows();
    repairLegacyKrakenLedgerQuantities();
    enrichKrakenWalletTransfers(
      depositStatuses.rows,
      withdrawalStatuses.rows,
      fundingBetaDeposits.rows,
      fundingBetaWithdrawals.rows,
    );
    rebuildKrakenTransferBookValuesAndCostBasis();
    writeKrakenHistory(getDb(), accountIdValue, dailyHistory, new Date().toISOString());
    recordSnapshot(accountIdValue);
    if(deepAudit&&tradeHistory.complete&&ledgerHistory.complete){
      getDb().prepare("UPDATE accounts SET raw_json=json_set(raw_json,'$.financeOsKrakenV2.lastDeepAuditAt',?,'$.financeOsKrakenV2.lastDeepAuditVersion',?) WHERE id=?").run(new Date().toISOString(),KRAKEN_HISTORY_AUDIT_VERSION,accountIdValue);
    }

    return {
      accountId: accountIdValue,
      holdings: holdings.length,
      trades: trades.length,
      unresolvedTradePairs,
      tradeLedgerEntriesStored,
      ledgers: ledgers.length,
      fundingBetaDeposits: fundingBetaDeposits.rows.length,
      fundingBetaWithdrawals: fundingBetaWithdrawals.rows.length,
      enrichedDeposits: depositStatuses.rows.length,
      enrichedWithdrawals: withdrawalStatuses.rows.length,
      earnAllocations: earn.activeStrategies,
      openMarginPositions: margin.openPositions,
      balanceSource: "BalanceEx",
      dailyHistory: dailyHistory.report,
      historyAuditMode: deepAudit ? "full" : "incremental",
      tradeHistoryComplete: tradeHistory.complete,
      ledgerHistoryComplete: ledgerHistory.complete,
    };
  });
  });
}


export function getKrakenStatus() {
  const db = getDb();
  const connection = db
    .prepare(
      "SELECT status, last_synced_at, last_error FROM connections WHERE provider = 'kraken' LIMIT 1",
    )
    .get();
  const account = db
    .prepare(
      "SELECT id, total_value_czk, raw_json FROM accounts WHERE provider = 'kraken' LIMIT 1",
    )
    .get();

  let raw: JsonObject = {};
  try {
    raw = account?.raw_json
      ? asObject(JSON.parse(String(account.raw_json)))
      : {};
  } catch {
    raw = {};
  }

  const v2 = asObject(raw.financeOsKrakenV2);
  const key = asObject(v2.key);
  const earn = asObject(v2.earn);
  const margin = asObject(v2.margin);
  const funding = asObject(v2.funding);
  const historyAudit = asObject(v2.historyAudit);
  const daily = asObject(v2.dailyHistory);
  const tradeHistoryAudit = asObject(historyAudit.trades);
  const ledgerHistoryAudit = asObject(historyAudit.ledgers);

  const transferAudit = db
    .prepare(
      "SELECT " +
        "SUM(CASE WHEN category LIKE 'wallet_transfer_%_unclassified' THEN 1 ELSE 0 END) AS unclassified_count, " +
        "SUM(CASE WHEN category LIKE 'wallet_transfer_%_owned' THEN 1 ELSE 0 END) AS owned_count, " +
        "SUM(CASE WHEN category LIKE 'wallet_transfer_%_unclassified' AND transfer_value_czk IS NOT NULL THEN 1 ELSE 0 END) AS unclassified_with_book_value " +
        "FROM transactions WHERE provider = 'kraken'",
    )
    .get();

  const costBasis = db
    .prepare(
      "SELECT realized_pnl_status, unrealized_pnl_status, raw_json " +
        "FROM accounts WHERE provider = 'kraken' LIMIT 1",
    )
    .get();
  let costRaw: JsonObject = {};
  try {
    costRaw = costBasis?.raw_json
      ? asObject(JSON.parse(String(costBasis.raw_json)))
      : {};
  } catch {
    costRaw = {};
  }
  const incompleteSymbols = Array.isArray(costRaw.incompleteCostBasisSymbols)
    ? costRaw.incompleteCostBasisSymbols.map(String)
    : [];

  const holdingRows = account?.id
    ? db
        .prepare(
          "SELECT market_value_czk, raw_json FROM holdings WHERE account_id = ?",
        )
        .all(String(account.id))
    : [];
  let heldValueCzk = 0;
  let availableValueCzk = 0;
  const balanceBuckets = new Map<string, number>();
  for (const row of holdingRows) {
    const holdingRaw = (() => {
      try {
        return row.raw_json
          ? asObject(JSON.parse(String(row.raw_json)))
          : {};
      } catch {
        return {};
      }
    })();
    const balance = asObject(holdingRaw.financeOsKrakenBalance);
    const totalQuantity = numberValue(balance.totalQuantity);
    const heldQuantity = numberValue(balance.heldTradeQuantity);
    const availableQuantity = numberValue(balance.availableQuantity);
    const valueCzk = numberValue(row.market_value_czk);
    if (totalQuantity > 0) {
      heldValueCzk += valueCzk * (heldQuantity / totalQuantity);
      availableValueCzk += valueCzk * (availableQuantity / totalQuantity);
    }
    const bucket = stringValue(balance.bucket, "unknown");
    balanceBuckets.set(
      bucket,
      (balanceBuckets.get(bucket) ?? 0) + valueCzk,
    );
  }

  return {
    connected: Boolean(connection),
    status: connection?.status ? String(connection.status) : "not_connected",
    lastSyncedAt: connection?.last_synced_at
      ? String(connection.last_synced_at)
      : null,
    lastError: connection?.last_error ? String(connection.last_error) : null,
    totalValueCzk:
      account?.total_value_czk === null ||
      account?.total_value_czk === undefined
        ? null
        : numberValue(account.total_value_czk),
    balanceSource:
      typeof v2.balanceSource === "string" ? v2.balanceSource : null,
    heldValueCzk,
    availableValueCzk,
    balanceBuckets: Object.fromEntries(balanceBuckets),
    earn: {
      available: earn.available === true,
      allocatedCzk: numberValue(earn.totalAllocatedCzk),
      rewardedCzk: numberValue(earn.totalRewardedCzk),
      activeStrategies: numberValue(earn.activeStrategies),
      error: typeof earn.error === "string" ? earn.error : null,
    },
    margin: {
      queryEnabled: margin.queryEnabled === true,
      openPositions: numberValue(margin.openPositions),
      error: typeof margin.error === "string" ? margin.error : null,
    },
    key: {
      name: typeof key.name === "string" ? key.name : null,
      hasHistoryRestriction: key.hasHistoryRestriction === true,
      hasExpiry: key.hasExpiry === true,
      validUntil: typeof key.validUntil === "string" ? key.validUntil : null,
      queryFrom: typeof key.queryFrom === "string" ? key.queryFrom : null,
      queryTo: typeof key.queryTo === "string" ? key.queryTo : null,
      exportDataEnabled: key.exportDataEnabled === true,
      marginQueryEnabled: key.marginQueryEnabled === true,
      ipAllowlistCount: numberValue(key.ipAllowlistCount),
    },
    dailyHistory: {
      status: stringValue(daily.status),
      reconstructedDays: numberValue(daily.reconstructedDays),
      missingDays: numberValue(daily.missingDays),
    },
    historyAudit: {
      mode:
        typeof historyAudit.mode === "string" ? historyAudit.mode : null,
      lastDeepAuditAt:
        typeof v2.lastDeepAuditAt === "string" ? v2.lastDeepAuditAt : null,
      trades: {
        pagesScanned: numberValue(tradeHistoryAudit.pagesScanned),
        providerCount: typeof tradeHistoryAudit.providerCount === "number" ? tradeHistoryAudit.providerCount : null,
        receivedCount: numberValue(tradeHistoryAudit.receivedCount, numberValue(tradeHistoryAudit.providerCount)),
        complete: tradeHistoryAudit.complete === true,
      },
      ledgers: {
        pagesScanned: numberValue(ledgerHistoryAudit.pagesScanned),
        providerCount: typeof ledgerHistoryAudit.providerCount === "number" ? ledgerHistoryAudit.providerCount : null,
        receivedCount: numberValue(ledgerHistoryAudit.receivedCount, numberValue(ledgerHistoryAudit.providerCount)),
        complete: ledgerHistoryAudit.complete === true,
      },
    },
    funding: {
      ownedTransfers: numberValue(transferAudit?.owned_count),
      unclassifiedTransfers: numberValue(transferAudit?.unclassified_count),
      unclassifiedTransfersWithBookValue: numberValue(
        transferAudit?.unclassified_with_book_value,
      ),
      betaDepositRows: numberValue(funding.betaDepositRows),
      betaWithdrawalRows: numberValue(funding.betaWithdrawalRows),
      betaDepositPages: numberValue(funding.betaDepositPages),
      betaWithdrawalPages: numberValue(funding.betaWithdrawalPages),
      betaDepositError:
        typeof funding.betaDepositError === "string"
          ? funding.betaDepositError
          : null,
      betaWithdrawalError:
        typeof funding.betaWithdrawalError === "string"
          ? funding.betaWithdrawalError
          : null,
      depositStatusRows: numberValue(funding.legacyDepositStatusRows),
      withdrawalStatusRows: numberValue(
        funding.legacyWithdrawalStatusRows,
      ),
      depositStatusError:
        typeof funding.legacyDepositStatusError === "string"
          ? funding.legacyDepositStatusError
          : null,
      withdrawalStatusError:
        typeof funding.legacyWithdrawalStatusError === "string"
          ? funding.legacyWithdrawalStatusError
          : null,
      api: typeof funding.api === "string" ? funding.api : null,
    },
    costBasis: {
      unresolvedTradePairCount: numberValue(costRaw.unresolvedTradePairCount),
      status:
        typeof costRaw.costBasisStatus === "string"
          ? costRaw.costBasisStatus
          : null,
      incompleteSymbols,
      realizedStatus: costBasis?.realized_pnl_status
        ? String(costBasis.realized_pnl_status)
        : null,
      unrealizedStatus: costBasis?.unrealized_pnl_status
        ? String(costBasis.unrealized_pnl_status)
        : null,
    },
  };
}
