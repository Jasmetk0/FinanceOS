import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

function source(path) {
  return readFileSync(new URL("../" + path, import.meta.url), "utf8");
}

test("app shell does not start a duplicate client autosync", () => {
  const appShell = source("components/app-shell.tsx");
  assert.equal(appShell.includes("<AutoSync"), false);
  assert.ok(
    (appShell.match(/prefetch=\{false\}/g) || []).length >= 3,
    "navigation links should not eagerly prefetch dynamic local routes",
  );
});

test("investments reuses dashboard holdings instead of querying dashboard twice", () => {
  const page = source("app/investments/page.tsx");
  assert.equal(page.includes("getHoldings"), false);
  assert.equal((page.match(/getDashboardData\s*\(/g) || []).length, 1);
  assert.equal((page.match(/projectInvestmentHoldings\s*\(/g) || []).length, 1);
  assert.ok(page.includes("const holdings = projectInvestmentHoldings(dashboard.holdings)"));
});

test("history analytics do not cross join transactions with snapshots", () => {
  const analytics = source("lib/server/analytics.ts");
  const dangerous = /LEFT JOIN transactions[\s\S]{0,500}LEFT JOIN snapshots/;
  assert.equal(
    dangerous.test(analytics),
    false,
    "transactions and snapshots must be aggregated independently before joining accounts",
  );
});

test("SQLite has account/date indexes for navigation analytics", () => {
  const db = source("lib/server/db.ts");
  assert.ok(db.includes("idx_transactions_account_occurred"));
  assert.ok(db.includes("idx_transactions_account_kind_scope"));
  assert.ok(db.includes("idx_snapshots_account_recorded"));
});



test("Trading 212 API backfill continues automatically while the app is open", () => {
  const autoSync = source("components/auto-sync.tsx");
  assert.ok(autoSync.includes("BACKFILL_RETRY_MS"));
  assert.ok(autoSync.includes("needsTrading212BackfillRetry"));
  assert.ok(autoSync.includes("history.ordersComplete !== true"));
  assert.ok(autoSync.includes('cardStatus === "requested"'));
  assert.ok(autoSync.includes("dailyHistory.assetsPending"));
  assert.ok(autoSync.includes("dailyHistory.partialDays"));
  assert.ok(autoSync.includes("scheduleBackfillRetry"));
});

test("background sync yields startup to interactive navigation", () => {
  const worker = source("scripts/background-sync.ps1");
  assert.ok(worker.includes("Start-Sleep -Seconds 30"));
  assert.ok(worker.includes("Save-FinanceOsBackup"));
  assert.ok(worker.includes("$lastVerifiedBackupPath"));
});


test("desktop launcher cleans stale Next.js generated state before rebuild", () => {
  const launcher = source("scripts/start-financeos.ps1");
  assert.ok(launcher.includes('$productionBuildId = Join-Path $nextBuild "BUILD_ID"'));
  assert.ok(launcher.includes('Remove-Item $nextBuild -Recurse -Force -ErrorAction Stop'));
  assert.ok(
    launcher.includes(
      'Building FinanceOS production bundle from a clean .next directory.',
    ),
  );
});

test("Windows credential protection explicitly loads the DPAPI assembly", () => {
  const keyStore = source("lib/server/master-key-store.ts");
  assert.ok(
    keyStore.includes(
      'Add-Type -AssemblyName System.Security -ErrorAction Stop;',
    ),
  );
  assert.ok(keyStore.includes("System.Security.Cryptography.ProtectedData"));
  assert.ok(keyStore.includes("DataProtectionScope]::CurrentUser"));
});
