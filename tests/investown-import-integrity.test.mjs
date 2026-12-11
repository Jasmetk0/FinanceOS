import test from "node:test";
import assert from "node:assert/strict";
import { deduplicateInvestownRows, valueInvestownBalances, investownAmountCzk, investownAmountInAccountCurrency } from "../lib/shared/investown-import-integrity.mjs";
import { summarizeInvestownPerformance } from "../lib/investown-semantics.mjs";
const rates = new Map([["CZK", 1], ["EUR", 25], ["USD", 20]]);
const item = (amount = 100, currency = "EUR", patch = {}) => ({
  row: { externalId: "1", occurredAt: "2026-12-01T10:00:00Z", type: "Vklad peněz", ...patch },
  occurredIso: "2026-12-01T10:00:00.000Z", amount, currency, amountCzk: amount * rates.get(currency),
});

test("explicit identical IDs count once, conflicting IDs reject and anonymous rows retain multiplicity", () => {
  const first = item();
  const result = deduplicateInvestownRows([first, structuredClone(first)]);
  assert.deepEqual(result.rows, [first]);
  assert.equal(result.duplicateRows, 1);
  assert.throws(() => deduplicateInvestownRows([first, item(200)]), /Conflicting Investown rows/);
  assert.throws(() => deduplicateInvestownRows([first, item(100, "USD")]), /Conflicting Investown rows/);
  assert.throws(() => deduplicateInvestownRows([first, item(100, "EUR", { projectName: "Different project" })]), /Conflicting Investown rows/);
  const anonymous = item(100, "CZK", { externalId: undefined });
  assert.equal(deduplicateInvestownRows([anonymous, structuredClone(anonymous)]).rows.length, 2);
});

test("EUR100 is CZK2500 regardless of historical CZK flow values", () => {
  const row = { ...item(), amountCzk: 2400 }; // historical rate differs from current valuation
  const value = valueInvestownBalances([row], [], "EUR", rates);
  assert.equal(value.wallet, 100);
  assert.equal(value.walletCzk, 2500);
  assert.equal(value.investedCzk, 0);
  assert.equal(investownAmountCzk(100, "EUR", rates), 2500);
});

test("wallets and project principal retain native units across currencies", () => {
  const rows = [item(100, "EUR"), item(-40, "EUR"), item(10, "USD")];
  const projects = [{ currency: "EUR", principal: 30, reserved: 10 }];
  const euro = valueInvestownBalances(rows, projects, "EUR", rates);
  assert.equal(euro.walletCzk, 1700);
  assert.equal(euro.principalCzk, 750);
  assert.equal(euro.reservedCzk, 250);
  assert.equal(euro.investedCzk, 1000);
  assert.equal(euro.wallet, 68);
  assert.equal(euro.invested, 40);
  assert.equal(euro.wallet + euro.invested, 108);
  const koruna = valueInvestownBalances(rows, projects, "CZK", rates);
  assert.equal(koruna.wallet, 1700);
  assert.equal(koruna.walletCzk + koruna.investedCzk, 2700);
});

test("native CZK arithmetic is unchanged and invalid rates never produce a valuation", () => {
  const value = valueInvestownBalances([item(1000, "CZK"), item(-400, "CZK")],
    [{ currency: "CZK", principal: 300, reserved: 100 }], "CZK", rates);
  assert.deepEqual(value, { accountRate: 1, walletCzk: 600, principalCzk: 300, reservedCzk: 100,
    investedCzk: 400, wallet: 600, principal: 300, reserved: 100, invested: 400 });
  for (const rate of [0, -1, null, NaN, Infinity]) {
    assert.throws(() => valueInvestownBalances([item()], [], "EUR", new Map([["EUR", rate]])));
  }
  assert.throws(() => investownAmountCzk(Infinity, "EUR", rates));
});

test("native profit preserves original amounts while historical CZK evidence keeps its own rate", () => {
  const rows = [
    { kind: "interest", amount: 10, currency: "EUR", amountCzk: 240 },
    { kind: "fee", amount: -2, currency: "EUR", amountCzk: -48 },
    { kind: "income", category: "external_reward", amount: 100, currency: "EUR", amountCzk: 2400 },
  ];
  const nativeProfit = entries => summarizeInvestownPerformance(entries.map(row => ({
    ...row, amountCzk: investownAmountInAccountCurrency(row.amount, row.currency, "EUR", rates),
  }))).investmentPnlCzk;
  assert.equal(nativeProfit([rows[0]]), 10);
  assert.equal(summarizeInvestownPerformance([rows[0]]).investmentPnlCzk, 240);
  assert.equal(nativeProfit(rows), 8);
  assert.equal(summarizeInvestownPerformance(rows).investmentPnlCzk, 192);
  // USD5 is EUR4 at the current USD20/EUR25 cross rate; historical CZK95 remains separate.
  const mixed = [...rows, { kind: "interest", amount: 5, currency: "USD", amountCzk: 95 }];
  assert.equal(nativeProfit(mixed), 12);
  assert.equal(summarizeInvestownPerformance(mixed).investmentPnlCzk, 287);
});
