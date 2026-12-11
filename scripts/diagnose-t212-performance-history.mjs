import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { createServer } from "node:net";
import { spawn, execFileSync } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { createRequire } from "node:module";
import { DatabaseSync } from "node:sqlite";
import { checkTrading212HistoryPresentation } from "./benchmark-trading212-performance.mjs";

assert.equal(process.argv.length, 3, "Usage: node scripts/diagnose-t212-performance-history.mjs <isolated-playwright-dir>");
const require = createRequire(join(resolve(process.argv[2]), "package.json"));
const { chromium } = require("playwright");
const dir = await mkdtemp(join(tmpdir(), "financeos-bench-t212-history-"));
const socket = createServer();
await new Promise((ok, fail) => { socket.once("error", fail); socket.listen(0, "127.0.0.1", ok); });
const port = socket.address().port;
await new Promise((ok, fail) => socket.close(error => error ? fail(error) : ok()));
const base = "http://127.0.0.1:" + port;
const child = spawn(process.execPath, [resolve("node_modules/next/dist/bin/next"), "start", "--hostname", "127.0.0.1", "--port", String(port)], {
  env: { ...process.env, FINANCEOS_DATA_DIR: dir, FINANCEOS_EXTERNAL_PRICE_FETCH: "off", NEXT_TELEMETRY_DISABLED: "1",
    FINANCEOS_LOCAL_MODEL_ENABLED: "0", FINANCEOS_LOCAL_MODEL_FINANCIAL_DATA: "0", FINANCEOS_LOCAL_MODEL: "" },
  stdio: ["ignore", "pipe", "pipe"], windowsHide: true,
});
let output = "", failure, browser;
for (const stream of [child.stdout, child.stderr]) stream.on("data", chunk => { output = (output + chunk.toString()).slice(-4000); });
child.on("error", error => { failure = error; });
const stopped = new Promise(ok => child.once("close", ok));
try {
  const started = Date.now();
  let ready = false;
  while (Date.now() - started < 60000) {
    if (failure || child.exitCode !== null || child.signalCode !== null) throw Error("Isolated server stopped: " + output);
    try {
      const response = await fetch(base + "/api/health", { signal: AbortSignal.timeout(1000) });
      if (response.ok && (await response.json()).app === "FinanceOS") { ready = true; break; }
    } catch { /* bounded startup retry */ }
    await delay(200);
  }
  assert.equal(ready, true, "Isolated production server must start");
  const initialized = await fetch(base + "/", { signal: AbortSignal.timeout(60000) });
  assert.equal(initialized.status, 200);
  await initialized.arrayBuffer();
  browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: "cs-CZ" });
  await context.route("**/*", route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const db = new DatabaseSync(join(dir, "financeos.sqlite"));
  let result;
  try {
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM accounts WHERE provider<>'manual'").get().n, 0);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM transactions").get().n, 0);
    result = await checkTrading212HistoryPresentation(page, base, db);
    assert.equal(result.portfolioRestored, true);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM accounts WHERE provider<>'manual'").get().n, 0);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM transactions").get().n, 0);
  } finally { db.close(); }
  assert.deepEqual(errors, []);
  const report = {
    productionCommit: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
    checkedAt: new Date().toISOString(), syntheticDataOnly: true, externalBrowserRequestsBlocked: true,
    actualProductionBuild: true, result,
  };
  console.log(JSON.stringify(report, null, 2));
  await writeFile("trading212-performance-browser.json", JSON.stringify(report, null, 2) + "\n");
} finally {
  if (browser) await browser.close();
  if (child.exitCode === null && child.signalCode === null) {
    child.kill();
    await Promise.race([stopped, delay(5000)]);
    if (child.exitCode === null && child.signalCode === null) {
      child.kill("SIGKILL");
      await Promise.race([stopped, delay(5000)]);
    }
  }
  if (child.exitCode === null && child.signalCode === null) throw Error("Isolated server did not stop; retained synthetic directory");
  await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
