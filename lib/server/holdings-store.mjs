/**
 * Replace an account's holding snapshot atomically. SAVEPOINT works both in
 * autocommit mode (API sync) and inside a caller's import transaction.
 * Rows have the same ordering as the explicit INSERT column list below.
 */
export function replaceHoldingRows(db, accountId, rows) {
  for (const row of rows) {
    if (row.length !== 13 || row[1] !== accountId) {
      throw new Error("Holding snapshot contains a row for another account or an invalid row.");
    }
  }

  db.exec("SAVEPOINT financeos_replace_holdings;");
  try {
    db.prepare("DELETE FROM holdings WHERE account_id = ?").run(accountId);
    const insert = db.prepare(`
      INSERT INTO holdings(
        id, account_id, asset_id, quantity, average_price, current_price,
        currency, market_value, market_value_czk, unrealized_pnl,
        unrealized_pnl_czk, updated_at, raw_json
      )
      VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const row of rows) insert.run(...row);
    db.exec("RELEASE SAVEPOINT financeos_replace_holdings;");
  } catch (error) {
    try {
      db.exec("ROLLBACK TO SAVEPOINT financeos_replace_holdings;");
      db.exec("RELEASE SAVEPOINT financeos_replace_holdings;");
    } catch (rollbackError) {
      // Surface both failures: a caller must not treat a failed rollback as safe.
      throw new AggregateError([error, rollbackError], "Holding replacement and rollback failed.");
    }
    throw error;
  }
}
