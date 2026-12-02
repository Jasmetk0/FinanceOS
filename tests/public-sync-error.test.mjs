import test from "node:test";
import assert from "node:assert/strict";
import { publicSyncError, genericSyncError } from "../lib/server/public-sync-error.ts";

test("unknown errors never expose response bodies, secrets, URLs or stacks", () => {
  const marker = "SYNTHETIC_SECRET_123";
  for (const value of [
    new Error("Authorization: Basic " + marker),
    new Error("https://example.test/?apiKey=" + marker),
    new Error("Unexpected token in JSON " + marker),
    new Error("Trading 212 request failed (HTTP 429).\n" + marker),
    new Error("Kraken returned an API error. " + marker),
    new Error("Incomplete Kraken history page " + marker),
    new Error("Kraken API key has permissions FinanceOS does not accept: " + marker),
    { message: marker, toString() { throw Error("must not stringify"); } },
    new Error(marker, { cause: new Error(marker) }),
    marker, null, undefined, 123,
  ]) assert.equal(publicSyncError(value), genericSyncError);
});
test("fixed diagnostics retain actionable statuses without remote text", () => {
  for (const message of [
    "Trading 212 request failed (HTTP 429).",
    "Kraken request failed with HTTP 401.",
    "Kraken Funding request failed with HTTP 503.",
    "Solana RPC failed with HTTP 502.",
    "Invalid Kraken history page",
    "Kraken history count changed during pagination; retry",
    "Invalid or repeated Kraken history entry",
    "Incomplete Kraken history page",
    "Kraken ledger contains an invalid amount, fee, timestamp or asset; audit not completed.",
    "Kraken trade has no valid timestamp.",
    "Invalid Solana signature page",
    "Kraken API key is missing required read-only permissions. Enable Query Funds, Query Closed Trades and Query Ledger.",
    "Kraken API key has permissions FinanceOS does not accept. Create a dedicated read-only key.",
    "Unsupported encrypted credential format.",
    "FinanceOS encrypted credentials could not be authenticated. Check the original master key.",
    "Trading 212 is not connected.",
    "Trading 212 historical order has no valid date; cursor not advanced.",
  ]) assert.equal(publicSyncError(new Error(message)), message);
  assert.equal(publicSyncError(new Error("Trading 212 request failed (HTTP 429).\n")), genericSyncError);
  assert.equal(publicSyncError(new Error("Solana RPC failed with HTTP 999.")), genericSyncError);
});
