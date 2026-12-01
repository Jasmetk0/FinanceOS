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
    "Trading 212 is not connected.",
    "Trading 212 historical order has no valid date; cursor not advanced.",
  ]) assert.equal(publicSyncError(new Error(message)), message);
  assert.equal(publicSyncError(new Error("Trading 212 request failed (HTTP 429).\n")), genericSyncError);
  assert.equal(publicSyncError(new Error("Solana RPC failed with HTTP 999.")), genericSyncError);
});
