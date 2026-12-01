import test from "node:test";
import assert from "node:assert/strict";
import {CardExportHttpError, cardExportRetryDelay, shouldShrinkCardExportWindow, publicCardExportError, redactCardExportState, CARD_EXPORT_GENERIC_ERROR} from "../lib/server/card-export-diagnostics.ts";

test("retry timing depends on actual HTTP status, never arbitrary error text", () => {
  for (const operation of ["request", "download"]) {
    assert.equal(cardExportRetryDelay(new CardExportHttpError(operation,429)),86400000);
    assert.equal(cardExportRetryDelay(new CardExportHttpError(operation,500)),3600000);
  }
  assert.equal(cardExportRetryDelay(new Error("TooManyRequests (429)")),3600000);
  for (const status of [400,413]) {
    assert.equal(shouldShrinkCardExportWindow(new CardExportHttpError("request",status),364),true);
    assert.equal(shouldShrinkCardExportWindow(new CardExportHttpError("request",status),1),false);
  }
  assert.equal(shouldShrinkCardExportWindow(new Error("(400)"),364),false);
  assert.equal(shouldShrinkCardExportWindow(new CardExportHttpError("request",429),364),false);
});
test("remote payloads and signed URLs are not copied to public diagnostics", () => {
  for (const value of [new Error("https://storage.example/file?sig=SYNTHETIC_SECRET"), "Trading 212 card export request failed (429): SYNTHETIC_SECRET", "Trading 212 card export request failed (HTTP 429).\n", {message:"secret"}])
    assert.equal(publicCardExportError(value),CARD_EXPORT_GENERIC_ERROR);
  assert.equal(publicCardExportError(new CardExportHttpError("request",429)),"Trading 212 card export request failed (HTTP 429).");
  assert.equal(publicCardExportError("Trading 212 odmítl dlouhý export; další sync zkusí 90 dní."),"Trading 212 odmítl dlouhý export; další sync zkusí 90 dní.");
});
test("full backup only redacts known diagnostic state without changing cursor evidence", () => {
  const row={provider:"trading212",key:"card_export_last_error",value:"SYNTHETIC_SECRET",updated_at:"2026-01-01"};
  assert.deepEqual(redactCardExportState(row),{...row,value:CARD_EXPORT_GENERIC_ERROR});
  assert.equal(row.value,"SYNTHETIC_SECRET");
  for (const other of [{...row,key:"card_export_cursor"},{...row,provider:"kraken"},{...row,value:null}]) assert.strictEqual(redactCardExportState(other),other);
});
