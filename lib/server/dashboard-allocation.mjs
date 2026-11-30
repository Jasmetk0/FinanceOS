/**
 * Preserve each P2P account's positive residual independently. Netting across
 * accounts would let overrepresented positions hide an unrelated cash balance.
 * One statement replaces the prior N+1 aggregate round trips.
 */
export function getP2pAllocationResidual(db) {
  const row = db.prepare(`
    SELECT COALESCE(SUM(MAX(0, COALESCE(a.total_value_czk, 0) -
      COALESCE((SELECT SUM(h.market_value_czk) FROM holdings h WHERE h.account_id = a.id), 0)
    )), 0) AS total
    FROM accounts a WHERE a.type = 'p2p'
  `).get();
  return Number(row?.total ?? 0);
}
