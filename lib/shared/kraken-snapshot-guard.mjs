function object(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function finiteNumber(value, message) {
  const number = typeof value === "number" ? value :
    typeof value === "string" && value.trim() ? Number(value) : NaN;
  if (!Number.isFinite(number)) throw Error(message);
  return number;
}

function balanceBucket(asset) {
  const suffix = asset.toUpperCase().split(".").at(-1);
  if (!asset.includes(".")) return "spot";
  return ({
    B: "yield_bearing", F: "auto_rewards", S: "legacy_staking",
    M: "opt_in_rewards", T: "tokenized",
  })[suffix] ?? "other";
}

/** Missing optional credit/hold fields mean zero; malformed supplied values do
 * not. Signed balances are valid (for example a margin currency liability).
 * https://docs.kraken.com/api-reference/account-data/get-extended-balance
 * Contract checked 2026-12-11.
 */
export function parseKrakenExtendedBalances(raw) {
  const message = "Kraken returned an invalid balance; previous snapshot retained.";
  if (!object(raw)) throw Error(message);
  const balances = new Map();
  for (const [asset, value] of Object.entries(raw)) {
    if (!asset.trim()) throw Error(message);
    const fields = object(value) ? value : {};
    const balance = finiteNumber(object(value) ? fields.balance : value, message);
    const optional = key => fields[key] === undefined ? 0 : finiteNumber(fields[key], message);
    const holdTrade = optional("hold_trade");
    const credit = optional("credit");
    const creditUsed = optional("credit_used");
    const available = balance + credit - creditUsed - holdTrade;
    if (!Number.isFinite(available)) throw Error(message);
    balances.set(asset, { balance, holdTrade, credit, creditUsed, available, bucket: balanceBucket(asset) });
  }
  return balances;
}

/** The request names one market pair, so an absent/ambiguous result must not
 * become a zero price or pick a different market's first quote. */
export function readKrakenTickerPrice(raw) {
  const message = "Kraken returned an invalid market price; previous snapshot retained.";
  if (!object(raw)) throw Error(message);
  const rows = Object.values(raw);
  if (rows.length !== 1 || !object(rows[0]) || !Array.isArray(rows[0].c)) throw Error(message);
  const price = finiteNumber(rows[0].c[0], message);
  if (price <= 0) throw Error(message);
  return price;
}

export function requireFiniteKrakenValuation(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw Error("Kraken returned an invalid valuation; previous snapshot retained.");
  }
  return value;
}

/** Validate used source fields before any balance, holding or ledger writes.
 * Negative fees are retained to support a provider rebate.
 * https://docs.kraken.com/api-reference/account-data/get-trades-history
 */
export function validateKrakenTrade(trade) {
  const message = "Kraken returned an invalid trade; previous snapshot retained.";
  if (!object(trade) || typeof trade.pair !== "string" || !trade.pair.trim() ||
      !["buy", "sell"].includes(trade.type)) throw Error(message);
  const timestamp = finiteNumber(trade.time, message);
  if (timestamp <= 0 || !Number.isFinite(new Date(timestamp * 1000).getTime())) throw Error(message);
  if (finiteNumber(trade.vol, message) <= 0 || finiteNumber(trade.price, message) <= 0 ||
      finiteNumber(trade.cost, message) < 0) throw Error(message);
  finiteNumber(trade.fee, message);
}
