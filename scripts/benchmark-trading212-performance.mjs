import assert from "node:assert/strict";

/** Synthetic account only. Real provider rows, keys and cursors are restored
 * exactly; no broker network or private profile is used by this browser check. */
export async function checkTrading212HistoryPresentation(page, base, db) {
  const file = db.prepare("PRAGMA database_list").all().find(row => row.name === "main")?.file;
  assert.ok(typeof file === "string" && /financeos-bench-[^/\\]+[/\\]financeos\.sqlite$/.test(file),
    "Only use a disposable FinanceOS benchmark database");
  db.exec("PRAGMA busy_timeout=5000");
  const id = "bench-performance-partial-trading212";
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM accounts WHERE id=?").get(id).n, 0);
  const stateKeys = [
    "card_account_id",
    ...["orders", "dividends", "cash"].flatMap(stream =>
      ["complete", "cursor", "recent_cursor"].map(kind => "history_v3:" + stream + ":" + kind)),
    "card_export_backfill_version", "card_export_backfill_complete_v3", "card_export_backfill_end_v3",
  ];
  const marks = stateKeys.map(() => "?").join(",");
  const readState = () => db.prepare("SELECT * FROM provider_sync_state WHERE provider='trading212' AND key IN (" + marks + ") ORDER BY key")
    .all(...stateKeys).map(row => ({ ...row }));
  const stateBefore = readState();
  const deleteState = db.prepare("DELETE FROM provider_sync_state WHERE provider='trading212' AND key IN (" + marks + ")");
  const putState = db.prepare("INSERT INTO provider_sync_state(provider,key,value,updated_at) VALUES('trading212',?,?,?)");
  const updatedAt = db.prepare("SELECT MAX(updated_at) AS value FROM accounts WHERE id LIKE 'bench-account-%'").get().value ?? new Date().toISOString();
  const contributionDate = new Date(Date.parse(updatedAt) - 365 * 86400_000).toISOString();
  const reconstruction = complete => JSON.stringify({
    financeOsHistoricalReconstruction: { transactionHistoryComplete: complete, cashHistoryComplete: complete },
  });
  const putDeposit = db.prepare("INSERT INTO transactions (id,provider,account_id,external_id,kind,occurred_at,currency,amount,amount_czk,category,flow_scope) VALUES (?,'trading212',?,?,'deposit',?,'CZK',1000,1000,'cash_in_external','external')");
  db.exec("BEGIN IMMEDIATE");
  try {
    db.prepare("INSERT INTO accounts (id,provider,external_id,name,type,currency,total_value_czk,invested_value_czk,cash_value_czk,total_value,invested_value,cash_value,realized_pnl_status,unrealized_pnl_status,updated_at,raw_json) VALUES (?,'trading212',?,'BENCH PARTIAL TRADING212','brokerage','CZK',2000,0,2000,2000,0,2000,'unavailable','unavailable',?,?)")
      .run(id, id, updatedAt, reconstruction(false));
    putDeposit.run(id + "-deposit", id, id + "-deposit", contributionDate);
    db.prepare("INSERT INTO snapshots (account_id,recorded_at,total_value_czk,cash_value_czk,invested_value_czk,source,quality) VALUES (?,?,2000,2000,0,'provider','verified')")
      .run(id, String(updatedAt).slice(0, 10));
    deleteState.run(...stateKeys);
    for (const [key, value] of Object.entries({
      card_account_id: id,
      "history_v3:orders:complete": "true", "history_v3:dividends:complete": "true", "history_v3:cash:complete": "true",
      "history_v3:cash:cursor": "/api/v0/equity/history/transactions?cursor=synthetic-missing-page",
      card_export_backfill_version: "v3", card_export_backfill_complete_v3: "true",
      card_export_backfill_end_v3: "2015-01-01T00:00:00.000Z",
    })) putState.run(key, value, updatedAt);
    db.exec("COMMIT");
  } catch (error) { db.exec("ROLLBACK"); throw error; }
  const soleAccount = db.prepare("SELECT COUNT(*) AS n FROM accounts WHERE type IN ('brokerage','crypto','p2p')").get().n === 1;
  const evidence = () => ({
    account: { ...db.prepare("SELECT * FROM accounts WHERE id=?").get(id) },
    transactions: db.prepare("SELECT * FROM transactions WHERE account_id=? ORDER BY id").all(id).map(row => ({ ...row })),
    snapshots: db.prepare("SELECT * FROM snapshots WHERE account_id=? ORDER BY recorded_at").all(id).map(row => ({ ...row })),
    state: readState(),
  });
  const stat = label => page.locator(".finance-stat").filter({ has: page.getByText(label, { exact: true }) }).locator(".finance-stat-value");
  const chartProfit = () => page.locator(".finance-chart").first().getByText("Zisk / ztráta celkem", { exact: true }).locator("..").locator("p").nth(1).innerText();
  const verifyProviderChart = async complete => {
    const chart = page.locator(".finance-chart").first();
    await chart.getByRole("button", { name: "Zisk / ztráta", exact: true }).click();
    await chart.getByRole("checkbox", { name: "Trading 212", exact: true }).check();
    // With only this incomplete account, every profit is unknown: the chart
    // correctly has no numeric series to draw. Multiaccount fixtures retain
    // their known manual series, so the provider tooltip is still required.
    if (soleAccount && !complete) {
      await chart.getByText("Pro zvolený filtr nejsou data.", { exact: true }).waitFor({ state: "visible" });
      assert.equal(await chart.locator('svg[tabindex="0"]').count(), 0);
      return;
    }
    const svg = chart.locator('svg[tabindex="0"]');
    await svg.waitFor({ state: "visible" });
    await svg.focus();
    await svg.press("Escape");
    await svg.press("ArrowLeft");
    const tooltip = chart.locator(".finance-chart-canvas .pointer-events-none").filter({ hasText: "Kapitál pro P/L:" });
    await tooltip.waitFor({ state: "visible" });
    const value = await tooltip.getByText("Trading 212", { exact: true }).locator("..").locator("span.font-mono").innerText();
    if (complete) assert.match(value, /^[+−-]?0\s*Kč$/u);
    else assert.equal(value, "—");
  };
  const verifyRow = async (complete, contributed = complete ? 2000 : 1000) => {
    const row = page.locator('tr[data-performance-account="' + id + '"]');
    await row.waitFor({ state: "visible" });
    const cells = await row.locator("td").allTextContents();
    assert.match(cells[1], /2[\s\u00a0\u202f]*000/);
    assert.match(cells[7], contributed === 2000 ? /2[\s\u00a0\u202f]*000/ : /1[\s\u00a0\u202f]*000/);
    assert.doesNotMatch(await row.innerText(), /Chybí ocenění části aktiv|Mintos/);
    if (!complete) {
      assert.match(await row.innerText(), /Není doložená celá historie vkladů a investic/);
      assert.deepEqual(cells.slice(-3).map(text => text.trim()), ["—", "—", "—"]);
    } else {
      assert.doesNotMatch(await row.innerText(), /Není doložená celá historie vkladů a investic/);
      assert.match(cells.at(-3).trim(), /^[+−-]?0\s*Kč$/u);
      for (const cell of cells.slice(-2)) assert.match(cell.trim(), /^[+−-]?0\s*%$/u);
    }
  };
  try {
    const pending = evidence();
    await page.goto(base + "/performance", { waitUntil: "load" });
    await verifyRow(false);
    await verifyProviderChart(false);
    assert.equal(await page.locator("[data-incomplete-valuation]").count(), 0);
    if (soleAccount) {
      assert.match(await stat("Investiční majetek").innerText(), /2[\s\u00a0\u202f]*000/);
      assert.equal(await chartProfit(), "—");
      for (const label of ["Odhad zisku", "Jednoduchý výnos", "XIRR"]) assert.equal(await stat(label).innerText(), "—");
    }
    await page.goto(base + "/accounts/" + id, { waitUntil: "load" });
    await page.locator("[data-incomplete-capital-history]").waitFor({ state: "visible" });
    assert.equal(await page.locator("[data-incomplete-valuation]").count(), 0);
    const daily = page.locator("#account-daily tbody tr");
    await daily.waitFor({ state: "visible" });
    let cells = await daily.locator("td").allTextContents();
    assert.match(cells[1], /2[\s\u00a0\u202f]*000/);
    assert.match(cells[9], /1[\s\u00a0\u202f]*000/);
    assert.deepEqual(cells.slice(10, 12).map(value => value.trim()), ["—", "—"]);
    assert.deepEqual(evidence(), pending, "browser reads must preserve financial rows and checkpoints");

    // Complete the missing page with its actual older deposit. The current
    // provider valuation and snapshot stay unchanged throughout this transition.
    db.exec("BEGIN IMMEDIATE");
    try {
      putDeposit.run(id + "-older", id, id + "-older", new Date(Date.parse(contributionDate) - 86400_000).toISOString());
      db.prepare("DELETE FROM provider_sync_state WHERE provider='trading212' AND key='history_v3:cash:cursor'").run();
      db.prepare("UPDATE accounts SET raw_json=? WHERE id=?").run(reconstruction(true), id);
      db.exec("COMMIT");
    } catch (error) { db.exec("ROLLBACK"); throw error; }
    const completed = evidence();
    assert.deepEqual(completed.snapshots, pending.snapshots);
    await page.reload({ waitUntil: "load" });
    assert.equal(await page.locator("[data-incomplete-capital-history]").count(), 0);
    await daily.waitFor({ state: "visible" });
    cells = await daily.locator("td").allTextContents();
    assert.match(cells[1], /2[\s\u00a0\u202f]*000/);
    assert.match(cells[9], /2[\s\u00a0\u202f]*000/);
    assert.match(cells[10].trim(), /^[+−-]?0\s*Kč$/u);
    assert.match(cells[11].trim(), /^[+−-]?0\s*%$/u);
    await page.goto(base + "/performance", { waitUntil: "load" });
    await verifyRow(true);
    await verifyProviderChart(true);
    if (soleAccount) {
      assert.equal(await page.locator("[data-incomplete-capital-history]").count(), 0);
      assert.match(await stat("Odhad zisku").innerText(), /^[+−-]?0\s*Kč$/u);
      for (const label of ["Jednoduchý výnos", "XIRR"]) assert.match(await stat(label).innerText(), /^[+−-]?0\s*%$/u);
      assert.match(await chartProfit(), /^[+−-]?0\s*Kč$/u);
    }
    assert.deepEqual(evidence(), completed);

    // Invalidate an already warm portfolio chart using only a provider cursor.
    // No transaction, account value, raw reconstruction or snapshot changes.
    putState.run("history_v3:cash:recent_cursor", "/api/v0/equity/history/transactions?cursor=synthetic-new-page", updatedAt);
    const pendingAgain = evidence();
    for (const key of ["account", "transactions", "snapshots"]) assert.deepEqual(pendingAgain[key], completed[key]);
    await page.reload({ waitUntil: "load" });
    await verifyRow(false, 2000);
    await verifyProviderChart(false);
    if (soleAccount) {
      assert.equal(await stat("Odhad zisku").innerText(), "—");
      assert.equal(await chartProfit(), "—");
    }
    await page.goto(base + "/accounts/" + id, { waitUntil: "load" });
    await page.locator("[data-incomplete-capital-history]").waitFor({ state: "visible" });
    await daily.waitFor({ state: "visible" });
    cells = await daily.locator("td").allTextContents();
    assert.match(cells[9], /2[\s\u00a0\u202f]*000/);
    assert.deepEqual(cells.slice(10, 12).map(value => value.trim()), ["—", "—"]);
    assert.deepEqual(evidence(), pendingAgain);
    db.prepare("DELETE FROM provider_sync_state WHERE provider='trading212' AND key='history_v3:cash:recent_cursor'").run();
    await page.goto(base + "/performance", { waitUntil: "load" });
    await verifyRow(true);
    await verifyProviderChart(true);
    if (soleAccount) {
      assert.match(await stat("Odhad zisku").innerText(), /^[+−-]?0\s*Kč$/u);
      assert.match(await chartProfit(), /^[+−-]?0\s*Kč$/u);
    }
    assert.deepEqual(evidence(), completed);
  } finally {
    db.exec("BEGIN IMMEDIATE");
    try {
      db.prepare("DELETE FROM snapshots WHERE account_id=?").run(id);
      db.prepare("DELETE FROM transactions WHERE account_id=?").run(id);
      db.prepare("DELETE FROM accounts WHERE id=?").run(id);
      deleteState.run(...stateKeys);
      for (const row of stateBefore) putState.run(row.key, row.value, row.updated_at);
      db.exec("COMMIT");
    } catch (error) { db.exec("ROLLBACK"); throw error; }
    assert.deepEqual(readState(), stateBefore);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM accounts WHERE id=?").get(id).n, 0);
  }
  return {
    knownCurrentValueRetained: true, partialHistoryHidesReturns: true,
    missingDepositThenCompleteEvidenceRestoresReturns: true, dailyTableVerified: true,
    portfolioRestored: soleAccount, providerChartVerified: true, warmCheckpointOnlyInvalidation: true, readOnlyFinancialEvidence: true, fixtureRestored: true,
  };
}
