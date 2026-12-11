import assert from "node:assert/strict";
import test from "node:test";
import { inspectSources, inspectDataFiles } from "../scripts/audit-source.mjs";

test("source inventory resolves aliases, JS to TS references and static dynamic imports", () => {
  const result = inspectSources([
    { path: "app/page.tsx", content: 'import { x } from "@/lib/value"; export { x as y } from "../lib/value.js"; const p = import("../lib/value.ts"); export default () => <div>{x}</div>;' },
    { path: "lib/value.ts", content: "export const x = 1;" },
  ]);
  assert.equal(result.parsedScripts, 2);
  assert.equal(result.literalLocalImports, 3);
  assert.deepEqual(result.errors, []);
  assert.ok(result.imports.every((item) => item.target === "lib/value.ts"));
});

test("source inventory reports actual syntax and import failures, ignoring code inside strings", () => {
  const result = inspectSources([
    { path: "scripts/example.mjs", content: 'import "../missing.mjs"; const fixture = "import \\"./fictional.mjs\\";"; const broken = ;' },
  ]);
  assert.equal(result.literalLocalImports, 1);
  assert.ok(result.errors.some((item) => item.code === "missing-local-import" && item.message.includes("../missing.mjs")));
  assert.ok(result.errors.some((item) => item.code === "syntax"));
  assert.ok(result.errors.every((item) => item.line === 1));
  assert.ok(result.errors.every((item) => !item.message.includes("fictional")));
});

test("source inventory retains case sensitivity and exposes computed imports as unverified", () => {
  const result = inspectSources([
    { path: "lib/main.mjs", content: 'import "./Value.ts"; const modulePath = "./value.ts"; const loaded = import(modulePath);' },
    { path: "lib/value.ts", content: "export const value = 1;" },
  ]);
  assert.equal(result.dynamicImports, 1);
  assert.equal(result.errors.length, 1);
  assert.equal(result.errors[0].code, "missing-local-import");
});

test("source inventory checks import types and CommonJS literal targets", () => {
  const result = inspectSources([
    { path: "lib/types.ts", content: 'export type Value = import("./missing").Value;' },
    { path: "scripts/example.cjs", content: 'const data = require("../data.json");' },
    { path: "data.json", content: "{}" },
  ]);
  assert.equal(result.literalLocalImports, 2);
  assert.equal(result.errors.length, 1);
  assert.equal(result.errors[0].file, "lib/types.ts");
});

test("configuration audit parses all YAML and JSON while accepting TypeScript JSON comments", () => {
  const result = inspectDataFiles([
    { path: ".github/workflows/check.yml", content: "name: Check\non:\n  pull_request:\njobs:\n  check:\n    runs-on: ubuntu-latest\n" },
    { path: "package.json", content: '{"private":true}' },
    { path: "tsconfig.json", content: '{// compiler config\n"compilerOptions":{"strict":true,},}' },
    { path: "README.md", content: "not configuration" },
  ]);
  assert.equal(result.parsedYaml, 1);
  assert.equal(result.parsedJson, 2);
  assert.deepEqual(result.errors, []);
});

test("configuration audit rejects invalid JSON, duplicate YAML keys and custom YAML tags", () => {
  const result = inspectDataFiles([
    { path: "broken.json", content: '{"broken":}' },
    { path: "duplicate.yml", content: "jobs: {}\njobs: {}\n" },
    { path: "custom.yaml", content: "object: !custom {}\n" },
  ]);
  assert.deepEqual(result.errors.map(item => item.code), ["json-syntax", "yaml-syntax", "yaml-syntax"]);
});
