"use strict";
// Diagnostic-only IPC control. Never imported by the application, never opens a debug port.
const { Session } = require("node:inspector/promises");
const inspector = require("node:inspector");
const { DatabaseSync } = require("node:sqlite");
const { performance } = require("node:perf_hooks");
const { createHash } = require("node:crypto");
const { writeFileSync } = require("node:fs");
const { join } = require("node:path");

if (!process.send || !process.env.FINANCEOS_ACCOUNT_PROFILE_DIR) {
  throw Error("Account profiler requires an isolated IPC child and artifact directory");
}
const channel = "financeos-account-profile-v1";
let session = null;
let sqlStats = null;
let sqlInstalled = false;
const sqlNames = new Map();
const statementNames = new WeakMap();
const requestStats = [];
let requestIndex = null;

function labelSql(sql) {
  const original = String(sql);
  let name = sqlNames.get(original);
  if (!name) {
    // SQL template only: do not record bound parameters, expandedSQL or row values.
    const normalized = original.replace(/'(?:''|[^'])*'/g, "'?'").replace(/\b\d+(?:\.\d+)?\b/g, "#").replace(/\s+/g, " ").trim();
    name = { id: createHash("sha256").update(normalized).digest("hex").slice(0, 16), template: normalized };
    sqlNames.set(original, name);
  }
  return name;
}
function recordSql(name, operation, milliseconds) {
  if (sqlStats === null) return;
  const key = name.id + ":" + operation;
  let row = sqlStats.get(key);
  if (!row) {
    row = { ...name, operation, count: 0, milliseconds: 0, maxMs: 0 };
    sqlStats.set(key, row);
  }
  row.count++;
  row.milliseconds += milliseconds;
  row.maxMs = Math.max(row.maxMs, milliseconds);
  if (requestIndex !== null) {
    const sample = requestStats[requestIndex];
    sample.calls++;
    sample.milliseconds += milliseconds;
  }
}
function installSql() {
  if (sqlInstalled) return;
  sqlInstalled = true;
  const scratch = new DatabaseSync(":memory:");
  const statementPrototype = Object.getPrototypeOf(scratch.prepare("SELECT 1"));
  scratch.close();
  const prepare = DatabaseSync.prototype.prepare;
  DatabaseSync.prototype.prepare = function measuredPrepare(sql, ...args) {
    const name = labelSql(sql);
    const start = performance.now();
    try {
      const statement = Reflect.apply(prepare, this, [sql, ...args]);
      statementNames.set(statement, name);
      return statement;
    } finally { recordSql(name, "prepare", performance.now() - start); }
  };
  const exec = DatabaseSync.prototype.exec;
  DatabaseSync.prototype.exec = function measuredExec(sql, ...args) {
    const name = labelSql(sql), start = performance.now();
    try { return Reflect.apply(exec, this, [sql, ...args]); }
    finally { recordSql(name, "exec", performance.now() - start); }
  };
  for (const method of ["all", "get", "run"]) {
    const original = statementPrototype[method];
    statementPrototype[method] = function measuredStatement(...args) {
      const name = statementNames.get(this) || labelSql(this.sourceSQL), start = performance.now();
      try { return Reflect.apply(original, this, args); }
      finally { recordSql(name, method, performance.now() - start); }
    };
  }
  const iterate = statementPrototype.iterate;
  statementPrototype.iterate = function measuredIterate(...args) {
    const name = statementNames.get(this) || labelSql(this.sourceSQL);
    const iterator = Reflect.apply(iterate, this, args);
    return new Proxy(iterator, {
      get(target, key) {
        if (key === Symbol.iterator) return function iteratorSelf() { return this; };
        const value = Reflect.get(target, key, target);
        if (typeof value !== "function") return value;
        return function measuredIteratorMethod(...values) {
          const start = performance.now();
          try { return Reflect.apply(value, target, values); }
          finally { recordSql(name, "iterate." + String(key), performance.now() - start); }
        };
      },
    });
  };
}
async function control(message) {
  switch (message.command) {
    case "ping":
      return { pid: process.pid, inspectorUrl: inspector.url() || null, node: process.version };
    case "cpu-start":
      if (session !== null || sqlStats !== null) throw Error("Another instrumentation session is active");
      session = new Session();
      session.connect();
      await session.post("Profiler.enable");
      await session.post("Profiler.setSamplingInterval", { interval: 1000 });
      await session.post("Profiler.start");
      return { intervalMicroseconds: 1000 };
    case "cpu-stop": {
      if (session === null) throw Error("CPU profiler is not active");
      const { profile } = await session.post("Profiler.stop");
      await session.post("Profiler.disable");
      session.disconnect();
      session = null;
      const file = join(process.env.FINANCEOS_ACCOUNT_PROFILE_DIR, "server.cpuprofile");
      writeFileSync(file, JSON.stringify(profile), { flag: "wx" });
      return { file, samples: profile.samples?.length || 0, nodes: profile.nodes.length };
    }
    case "sql-start":
      if (session !== null || sqlStats !== null) throw Error("Another instrumentation session is active");
      installSql();
      sqlStats = new Map();
      requestStats.length = 0;
      requestIndex = null;
      return { methods: ["prepare", "exec", "all", "get", "run", "iterate"] };
    case "sql-request-start":
      if (sqlStats === null || requestIndex !== null) throw Error("Invalid SQL request interval");
      requestIndex = requestStats.length;
      requestStats.push({ calls: 0, milliseconds: 0 });
      return { index: requestIndex };
    case "sql-request-stop":
      if (requestIndex === null) throw Error("No SQL request interval");
      requestIndex = null;
      return {};
    case "sql-stop": {
      if (sqlStats === null || requestIndex !== null) throw Error("Invalid SQL session stop");
      const summary = { queries: [...sqlStats.values()].sort((a, b) => b.milliseconds - a.milliseconds), requests: [...requestStats] };
      sqlStats = null;
      return summary;
    }
    case "self-test":
      if (process.env.FINANCEOS_ACCOUNT_PROFILE_SELFTEST !== "1") throw Error("Self-test is not enabled");
      {
        const db = new DatabaseSync(":memory:");
        db.exec("CREATE TABLE sample(value INTEGER)");
        const insert = db.prepare("INSERT INTO sample(value) VALUES(?)");
        for (let i = 0; i < 250; i++) insert.run(i);
        const value = db.prepare("SELECT sum(value) AS n FROM sample").get().n;
        const rows = [...db.prepare("SELECT value FROM sample ORDER BY value").iterate()];
        db.prepare("SELECT value FROM sample LIMIT 2").all();
        db.close();
        const started = performance.now();
        let sum = 0;
        while (performance.now() - started < 80) for (let i = 0; i < 1000; i++) sum += Math.sqrt(i);
        return { value, rows: rows.length, finite: Number.isFinite(sum) };
      }
    default:
      throw Error("Unknown profile command");
  }
}
let queue = Promise.resolve();
process.on("message", (message) => {
  if (!message || message.channel !== channel || !Number.isSafeInteger(message.id)) return;
  queue = queue.then(async () => {
    try { process.send?.({ channel, id: message.id, ok: true, result: await control(message) }); }
    catch (error) { process.send?.({ channel, id: message.id, ok: false, error: String(error?.message || error) }); }
  });
});
