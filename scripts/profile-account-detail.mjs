import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { access, mkdir, mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir, cpus, platform, release, arch } from "node:os";
import { join, resolve, dirname, relative, isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "node:net";
import { performance } from "node:perf_hooks";
import { setTimeout as sleep } from "node:timers/promises";
import { SourceMap } from "node:module";
import { DatabaseSync } from "node:sqlite";
import { seedBenchmarkDatabase } from "./benchmark-fixture.mjs";
import { PROFILES, summarizeSamples } from "./benchmark-stats.mjs";

const baseSha = "e3e54a4c3f367812a5773d55c2816396b745e32f";
const auditSha = "44ecd042c7d29a93ec4d2a60d53eeea3aea4997a";
const here = dirname(fileURLToPath(import.meta.url));
const preload = join(here, "profile-account-preload.cjs");
const clock = join(here, "benchmark-fixture-clock.cjs");
const channel = "financeos-account-profile-v1";
const accountPath = "/accounts/bench-account-0";
const routes = [
  ["/", "Přehled majetku"], ["/investments", "Investice"], ["/performance", "Výkonnost"],
  ["/history", "Historie"], ["/transactions", "Transakce"], [accountPath, "BENCH ACCOUNT 0"],
  ["/analyst", "AI analytik"], ["/api/export/ai-context", "reportingCurrency"],
];
let commandId = 0;
function command(child, operation) {
  return new Promise((ok, fail) => {
    const id = ++commandId;
    const timeout = setTimeout(() => finish(Error("IPC timeout: " + operation)), 30000);
    function finish(error, result) {
      clearTimeout(timeout);
      child.off("message", message); child.off("exit", exit); child.off("error", failure);
      if (error) fail(error); else ok(result);
    }
    function message(value) {
      if (value?.channel === channel && value.id === id)
        finish(value.ok ? null : Error(value.error), value.result);
    }
    function exit(code, signal) { finish(Error("Profiler exited: " + code + "/" + signal)); }
    function failure(error) { finish(error); }
    child.on("message", message); child.once("exit", exit); child.once("error", failure);
    child.send({ channel, id, command: operation }, (error) => { if (error) finish(error); });
  });
}
async function stopChild(child) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const closed = new Promise((ok) => child.once("close", ok));
  child.kill();
  await Promise.race([closed, sleep(5000)]);
  if (child.exitCode === null && child.signalCode === null) {
    child.kill("SIGKILL");
    await Promise.race([closed, sleep(5000)]);
  }
  if (child.exitCode === null && child.signalCode === null) throw Error("Profile server did not stop");
}
async function selfTest() {
  const dir = await mkdtemp(join(tmpdir(), "financeos-profile-selftest-"));
  const child = spawn(process.execPath, ["--require", preload, "-e", "setInterval(() => {}, 1000)"], {
    env: { ...process.env, FINANCEOS_ACCOUNT_PROFILE_DIR: dir, FINANCEOS_ACCOUNT_PROFILE_SELFTEST: "1" },
    stdio: ["ignore", "inherit", "inherit", "ipc"],
  });
  try {
    assert.equal((await command(child, "ping")).inspectorUrl, null);
    await command(child, "cpu-start");
    assert.deepEqual(await command(child, "self-test"), { value: 31125, rows: 250, finite: true });
    const cpu = await command(child, "cpu-stop");
    assert.ok(cpu.samples > 0);
    const profile = JSON.parse(await readFile(cpu.file, "utf8"));
    assert.ok(profile.nodes.length > 0 && profile.samples.length > 0);
    await command(child, "sql-start");
    await command(child, "sql-request-start");
    assert.deepEqual(await command(child, "self-test"), { value: 31125, rows: 250, finite: true });
    await command(child, "sql-request-stop");
    const sql = await command(child, "sql-stop");
    assert.ok(sql.queries.some((row) => row.operation === "run" && row.count === 250));
    assert.ok(sql.queries.some((row) => row.operation === "iterate.next" && row.count === 251));
    assert.ok(sql.requests[0].calls >= 506 && sql.requests[0].milliseconds > 0);
    assert.ok(sql.queries.every((row) => !row.template.includes("31125")));
    console.log("Account profiling IPC, explicit CPU stop, SQL hooks and no-debug-port self-test passed.");
  } finally { await stopChild(child); await rm(dir, { recursive: true, force: true }); }
}
if (process.argv.slice(2).includes("--self-test")) {
  if (process.argv.length !== 3) throw Error("Self-test accepts no additional options");
  await selfTest();
} else {
  await run();
}
async function run() {
  const flags = new Map(), args = process.argv.slice(2);
  while (args.length) {
    const key = args.shift(), value = args.shift();
    if (!["--base", "--audit", "--candidate", "--candidate-sha", "--as-of", "--output", "--samples", "--profile-samples"].includes(key) ||
        !value || flags.has(key)) throw Error("Invalid profile option: " + key);
    flags.set(key, value);
  }
  for (const key of ["--base", "--audit", "--as-of", "--output"]) if (!flags.has(key)) throw Error("Missing " + key);
  const samples = Number(flags.get("--samples") || 15), profileSamples = Number(flags.get("--profile-samples") || 40);
  if (!Number.isInteger(samples) || samples < 7 || samples > 30 ||
      !Number.isInteger(profileSamples) || profileSamples < 20 || profileSamples > 100) throw Error("Invalid sample count");
  const asOf = flags.get("--as-of");
  if (asOf !== new Date().toISOString().slice(0, 10)) throw Error("Fresh fixture must use today's UTC date");
  const output = resolve(flags.get("--output"));
  await mkdir(output, { recursive: true });
  const variants = [
    { name: "base", sha: baseSha, directory: resolve(flags.get("--base")) },
    { name: "audit", sha: auditSha, directory: resolve(flags.get("--audit")) },
  ];
  if (flags.has("--candidate") || flags.has("--candidate-sha")) {
    if (!flags.has("--candidate") || !/^[a-f0-9]{40}$/.test(flags.get("--candidate-sha") || "")) throw Error("Candidate requires pinned directory and SHA");
    variants.push({ name: "candidate", sha: flags.get("--candidate-sha"), directory: resolve(flags.get("--candidate")) });
  }
  for (const variant of variants) {
    variant.actualSha = git(variant.directory, "rev-parse", "HEAD");
    assert.equal(variant.actualSha, variant.sha);
    assert.equal(git(variant.directory, "status", "--porcelain", "--untracked-files=no"), "");
    await access(join(variant.directory, ".next", "BUILD_ID"));
    variant.lockHash = hash(await readFile(join(variant.directory, "package-lock.json")));
    variant.nextVersion = JSON.parse(await readFile(join(variant.directory, "node_modules/next/package.json"), "utf8")).version;
  }
  const harnessFiles = ["profile-account-detail.mjs", "profile-account-preload.cjs", "benchmark-fixture.mjs", "benchmark-stats.mjs", "benchmark-fixture-clock.cjs"];
  const harnessHashes = Object.fromEntries(await Promise.all(harnessFiles.map(async (name) => [name, hash(await readFile(join(here, name)))])));
  const report = {
    schema: 1, diagnosticRevision: git(resolve(here, ".."), "rev-parse", "HEAD"),
    node: process.version, v8: process.versions.v8, platform: platform(), release: release(), arch: arch(),
    cpu: cpus()[0]?.model, logicalCpus: cpus().length, fixture: "large", fixtureAsOf: asOf,
    fixtureCalendarIso: asOf + "T12:00:00.000Z", counts: PROFILES.large, harnessHashes, variants, samples, profileSamples,
    timingNotes: "Headers resolve fetch; total consumes full body before marker checks. No browser hydration. tailMs is paired total-headers. No profiling preload during latency runs.",
    workloadNotes: "Each isolated fresh database/process warms all eight original routes three times in original order. Mixed phase repeats all eight; isolated phase repeats only account detail. CPU and SQL are separate fresh processes after identical warmup.",
    fixtureNotes: "Common 44ecd seed/clock; real Date.now/performance.now/timers. Fresh fixture retains XIRR work. No network pricing/model, credentials or user data.",
    timing: [], profiles: [], sql: [],
  };
  await saveReport();
  const order = [...variants, ...[...variants].reverse()];
  for (let i = 0; i < order.length; i++) {
    const variant = order[i], label = String(i + 1).padStart(2, "0") + "-" + variant.name;
    const result = await withServer(variant, label, false, async (server) => {
      const firstPass = await warm(server);
      const mixed = [], isolated = [];
      for (let n = 0; n < samples; n++) for (const [path, marker] of routes) {
        const sample = await request(server.base, path, marker);
        if (path === accountPath) mixed.push(sample);
      }
      for (let n = 0; n < samples; n++) isolated.push(await request(server.base, accountPath, "BENCH ACCOUNT 0"));
      return { variant: variant.name, sha: variant.sha, label, firstPass, mixed: summarize(mixed), isolated: summarize(isolated) };
    });
    report.timing.push(result);
    console.log("TIMING " + JSON.stringify(result));
    await saveReport();
  }
  for (const variant of variants) {
    const cpu = await withServer(variant, "cpu-" + variant.name, true, async (server, dir) => {
      await warm(server);
      assert.equal((await command(server.child, "ping")).inspectorUrl, null);
      await command(server.child, "cpu-start");
      const samples = [];
      for (let n = 0; n < profileSamples; n++) samples.push(await request(server.base, accountPath, "BENCH ACCOUNT 0"));
      const saved = await command(server.child, "cpu-stop");
      const summary = await summarizeCpu(saved.file, variant.directory, dir);
      return { variant: variant.name, requests: profileSamples, instrumentedLatency: summarize(samples), ...summary };
    });
    report.profiles.push(cpu);
    console.log("CPU " + JSON.stringify(cpu));
    await saveReport();
    const sql = await withServer(variant, "sql-" + variant.name, true, async (server) => {
      await warm(server);
      await command(server.child, "sql-start");
      const requestSamples = [];
      for (let n = 0; n < samples; n++) {
        await command(server.child, "sql-request-start");
        requestSamples.push(await request(server.base, accountPath, "BENCH ACCOUNT 0"));
        await command(server.child, "sql-request-stop");
      }
      const result = await command(server.child, "sql-stop");
      return { variant: variant.name, requests: requestSamples.length, instrumentedLatency: summarize(requestSamples), ...result };
    });
    report.sql.push(sql);
    console.log("SQL " + JSON.stringify(sql));
    await saveReport();
  }
  for (const variant of variants) assert.equal(git(variant.directory, "status", "--porcelain", "--untracked-files=no"), "");
  await writeFile(join(output, "summary.md"), markdown(report), { flag: "wx" });
  console.log(markdown(report));
  async function saveReport() { await writeFile(join(output, "report.json"), JSON.stringify(report, null, 2) + "\n"); }
  async function warm(server) {
    const first = [];
    for (let pass = 0; pass < 3; pass++) for (const [path, marker] of routes) {
      const sample = await request(server.base, path, marker);
      if (pass === 0) first.push({ path, ...sample });
    }
    return first;
  }
  async function withServer(variant, label, instrumented, execute) {
    const dataDir = await mkdtemp(join(tmpdir(), "financeos-account-profile-"));
    const artifactDir = join(output, label);
    await mkdir(artifactDir);
    let server;
    try {
      server = await start(variant, dataDir, false, artifactDir);
      await request(server.base, "/", "Přehled majetku");
      await server.stop(); server = null;
      const counts = seedBenchmarkDatabase(join(dataDir, "financeos.sqlite"), PROFILES.large, asOf);
      const fixture = inspectFixture(join(dataDir, "financeos.sqlite"));
      await writeFile(join(artifactDir, "fixture.json"), JSON.stringify({ counts, ...fixture }, null, 2) + "\n");
      server = await start(variant, dataDir, instrumented, artifactDir);
      const result = await execute(server, artifactDir);
      return { counts, fixture, ...result };
    } finally {
      if (server) { await server.stop(); await writeFile(join(artifactDir, "server.log"), server.logs()); }
      await rm(dataDir, { recursive: true, force: true });
    }
  }
  async function start(variant, dataDir, instrumented, artifactDir) {
    const port = await freePort(), base = "http://127.0.0.1:" + port;
    const child = spawn(process.execPath, [
      "--require", clock, ...(instrumented ? ["--require", preload] : []),
      join(variant.directory, "node_modules/next/dist/bin/next"), "start", "--hostname", "127.0.0.1", "--port", String(port),
    ], {
      cwd: variant.directory,
      env: { ...process.env, FINANCEOS_DATA_DIR: dataDir, FINANCEOS_EXTERNAL_PRICE_FETCH: "off", NEXT_TELEMETRY_DISABLED: "1",
        FINANCEOS_LOCAL_MODEL_ENABLED: "0", FINANCEOS_LOCAL_MODEL_FINANCIAL_DATA: "0", FINANCEOS_LOCAL_MODEL: "",
        FINANCEOS_BENCHMARK_CALENDAR_ISO: asOf + "T12:00:00.000Z",
        ...(instrumented ? { FINANCEOS_ACCOUNT_PROFILE_DIR: artifactDir } : {}),
      },
      stdio: ["ignore", "pipe", "pipe", ...(instrumented ? ["ipc"] : [])],
    });
    let logs = "", failure;
    child.on("error", (error) => { failure = error; });
    for (const stream of [child.stdout, child.stderr]) stream.on("data", (chunk) => { logs = (logs + chunk.toString()).slice(-20000); });
    const started = performance.now();
    try {
      while (performance.now() - started < 60000) {
        if (failure || child.exitCode !== null || child.signalCode !== null) throw Error("Server failed: " + logs);
        try {
          const response = await fetch(base + "/api/health", { signal: AbortSignal.timeout(1000) });
          if (response.ok && (await response.json()).app === "FinanceOS") return { base, child, logs: () => logs, stop: () => stopChild(child) };
        } catch { /* Wait for readiness within the fixed deadline. */ }
        await sleep(100);
      }
      throw Error("Server readiness timeout: " + logs);
    } catch (error) { await stopChild(child); throw error; }
  }
}
function hash(content) { return createHash("sha256").update(content).digest("hex"); }
function git(cwd, ...args) { return execFileSync("git", args, { cwd, encoding: "utf8" }).trim(); }
async function freePort() {
  const socket = createServer();
  await new Promise((ok, fail) => { socket.once("error", fail); socket.listen(0, "127.0.0.1", ok); });
  const port = socket.address().port;
  await new Promise((ok, fail) => socket.close((error) => error ? fail(error) : ok()));
  return port;
}
async function request(base, path, marker) {
  const started = performance.now();
  const response = await fetch(base + path, { signal: AbortSignal.timeout(60000), redirect: "error", cache: "no-store" });
  const headersMs = performance.now() - started;
  const bytes = Buffer.from(await response.arrayBuffer());
  const totalMs = performance.now() - started;
  const body = bytes.toString("utf8");
  if (response.status !== 200 || !body.includes(marker) || body.includes("NEXT_HTTP_ERROR_FALLBACK;500") ||
      body.includes("BAILOUT_TO_CLIENT_SIDE_RENDERING") && !body.includes("<main"))
    throw Error("Invalid synthetic response " + path + " HTTP " + response.status);
  return { headersMs, totalMs, tailMs: totalMs - headersMs, bytes: bytes.length };
}
function summarize(rows) {
  return { headersMs: summarizeSamples(rows.map((x) => x.headersMs)), totalMs: summarizeSamples(rows.map((x) => x.totalMs)),
    tailMs: summarizeSamples(rows.map((x) => x.tailMs)), bytes: summarizeSamples(rows.map((x) => x.bytes)), raw: rows };
}
function inspectFixture(path) {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    return {
      account: { ...db.prepare("SELECT provider,total_value_czk,cash_value_czk,updated_at FROM accounts WHERE id='bench-account-0'").get() },
      transactionKinds: db.prepare("SELECT kind,COUNT(*) AS count,SUM(amount_czk) AS amountCzk,MIN(occurred_at) AS first,MAX(occurred_at) AS last FROM transactions WHERE account_id='bench-account-0' GROUP BY kind ORDER BY kind").all().map((row) => ({ ...row })),
      holdings: db.prepare("SELECT COUNT(*) AS n FROM holdings WHERE account_id='bench-account-0'").get().n,
      snapshots: db.prepare("SELECT COUNT(*) AS n FROM snapshots WHERE account_id='bench-account-0'").get().n,
    };
  } finally { db.close(); }
}
async function summarizeCpu(file, directory, artifactDir) {
  const profile = JSON.parse(await readFile(file, "utf8"));
  const nodes = new Map(profile.nodes.map((node) => [node.id, node]));
  const parents = new Map();
  for (const node of profile.nodes) for (const child of node.children || []) parents.set(child, node.id);
  const self = new Map(), inclusive = new Map();
  for (let i = 0; i < (profile.samples || []).length; i++) {
    const id = profile.samples[i], ms = (profile.timeDeltas?.[i] || 0) / 1000;
    self.set(id, (self.get(id) || 0) + ms);
    for (let ancestor = id; ancestor !== undefined; ancestor = parents.get(ancestor)) inclusive.set(ancestor, (inclusive.get(ancestor) || 0) + ms);
  }
  const maps = new Map();
  async function frame(id, milliseconds) {
    const callFrame = nodes.get(id)?.callFrame || {};
    const row = { function: callFrame.functionName || "(anonymous)", file: callFrame.url || "", line: (callFrame.lineNumber ?? -1) + 1,
      column: (callFrame.columnNumber ?? -1) + 1, milliseconds };
    let path;
    try { path = row.file.startsWith("file:") ? fileURLToPath(row.file) : row.file; } catch { return row; }
    if (isAbsolute(path) && !relative(directory, path).startsWith("..")) {
      row.file = relative(directory, path);
      if (!maps.has(path)) {
        try {
          const source = await readFile(path, "utf8");
          const reference = [...source.matchAll(/[#@] sourceMappingURL=([^\s]+)/g)].at(-1)?.[1];
          const mapPath = reference && !reference.startsWith("data:") ? resolve(dirname(path), reference) : path + ".map";
          maps.set(path, new SourceMap(JSON.parse(await readFile(mapPath, "utf8"))));
        } catch { maps.set(path, null); }
      }
      const entry = maps.get(path)?.findEntry(callFrame.lineNumber, callFrame.columnNumber);
      if (entry?.originalSource) row.original = { file: entry.originalSource, line: entry.originalLine + 1, column: entry.originalColumn + 1, name: entry.name || null };
    }
    return row;
  }
  const top = async (rows) => Promise.all([...rows].sort((a, b) => b[1] - a[1]).slice(0, 50).map(([id, ms]) => frame(id, ms)));
  const summary = { intervalMicroseconds: 1000, samples: profile.samples?.length || 0,
    durationMs: (profile.endTime - profile.startTime) / 1000, topSelf: await top(self), topInclusive: await top(inclusive) };
  await writeFile(join(artifactDir, "cpu-summary.json"), JSON.stringify(summary, null, 2) + "\n");
  return summary;
}
function markdown(report) {
  const lines = ["# Synthetic account detail diagnostics", "", "Separate unprofiled latency runs; pinned builds on one runner. Time includes full HTTP response, not browser hydration.", "",
    "| Order | Variant | Workload | Headers median ms | Paired tail median ms | Full body median ms | Full body p95 ms | Bytes median |",
    "|---|---|---|---:|---:|---:|---:|---:|"];
  for (const row of report.timing) for (const mode of ["mixed", "isolated"]) {
    const s = row[mode];
    lines.push("| " + [row.label, row.variant, mode, s.headersMs.median.toFixed(2), s.tailMs.median.toFixed(2), s.totalMs.median.toFixed(2), s.totalMs.p95.toFixed(2), s.bytes.median].join(" | ") + " |");
  }
  lines.push("", "CPU and SQL windows are separate instrumented diagnostics. Their latency is not compared with the table. Raw profiles, top frames, sanitized SQL templates, fixture metadata and samples are included.", "");
  return lines.join("\n");
}
