import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

// Compile only the production formatters; no component copy, React render or
// application/database initialization is required for these string contracts.
const source = readFileSync(new URL("../components/account-daily-history-table.tsx", import.meta.url), "utf8");
const ast = ts.createSourceFile("account-daily-history-table.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const names = new Set(["wholeNumberFormatter", "decimalNumberFormatter", "money", "flow", "pct"]);
const declarations = ast.statements.filter(node =>
  (ts.isFunctionDeclaration(node) && names.has(node.name?.text)) ||
  (ts.isVariableStatement(node) && node.declarationList.declarations.some(declaration =>
    ts.isIdentifier(declaration.name) && names.has(declaration.name.text))));
assert.equal(declarations.length, names.size, "Every production formatter declaration must be included");
const { outputText } = ts.transpileModule(declarations.map(node => node.getText(ast)).join("\n"), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
});
const { money, flow, pct } = new Function(outputText + "\nreturn { money, flow, pct };")();

// The previous displayed strings are the compatibility oracle. Check exact
// Unicode output, including grouping spaces, rounding and the sign of -0.
const previousMoney = value => value === null ? "—" :
  value.toLocaleString("cs-CZ", { maximumFractionDigits: Math.abs(value) < 1000 ? 2 : 0 }) + " Kč";
const previousFlow = value => Math.abs(value) < 0.005 ? "—" : previousMoney(value);
const previousPct = value => value === null ? "—" :
  (value > 0 ? "+" : "") + value.toLocaleString("cs-CZ", { maximumFractionDigits: 2 }) + " %";

const magnitudes = [
  0, Number.MIN_VALUE, Number.EPSILON, 0.004999999999, 0.005, 0.005000000001,
  0.009, 0.0149, 0.015, 0.995, 1.005, 9.995, 99.995,
  999.49, 999.5, 999.9949, 999.995, 999.999999, 1000, 1000.000001,
  1000.49, 1000.5, 1000.995, 12345.6789, 1000000.005,
  Number.MAX_SAFE_INTEGER, Number.MAX_VALUE, Infinity,
];
const values = [...magnitudes, ...magnitudes.map(value => -value), NaN];
const label = value => Object.is(value, -0) ? "-0" : String(value);

test("daily history money preserves rounding boundaries, signs, nulls and large values", () => {
  for (const value of [null, ...values])
    assert.equal(money(value), previousMoney(value), "money(" + label(value) + ")");
  assert.notEqual(money(-0), money(0), "Negative zero remains visible outside flow suppression");
});

test("daily history flow keeps the original strict half-cent suppression boundary", () => {
  for (const value of values)
    assert.equal(flow(value), previousFlow(value), "flow(" + label(value) + ")");
  for (const value of [0, -0, 0.004999999999, -0.004999999999])
    assert.equal(flow(value), "—");
  for (const value of [0.005, -0.005])
    assert.notEqual(flow(value), "—");
});

test("daily history percentages preserve explicit positive signs and negative zero", () => {
  for (const value of [null, ...values])
    assert.equal(pct(value), previousPct(value), "pct(" + label(value) + ")");
  assert.equal(pct(0), "0 %");
  assert.equal(pct(-0), "-0 %");
  assert.equal(pct(1), "+1 %");
});
