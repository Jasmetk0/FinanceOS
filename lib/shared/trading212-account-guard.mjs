/**
 * The account endpoint is a complete snapshot. Missing source fields must
 * never be promoted to zero before replacing a previously valid portfolio.
 * Contract: https://docs.trading212.com/api/accounts/getaccountsummary
 */
const object = value => value !== null && typeof value === "object" && !Array.isArray(value);
const money = value => (typeof value === "number" && Number.isFinite(value)) ||
  (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value)));

export function assertTrading212AccountSummary(payload) {
  const fail = field => {
    throw new RangeError("Trading 212: neplatný souhrn účtu (" + field + "). Předchozí portfolio nebylo přepsáno.");
  };
  if (!object(payload) || !object(payload.cash) || !object(payload.investments)) fail("struktura");
  if (!(typeof payload.id === "number" && Number.isSafeInteger(payload.id) && payload.id >= 0) &&
      !(typeof payload.id === "string" && payload.id.trim() !== "")) fail("id");
  if (typeof payload.currency !== "string" || !/^[A-Z]{3}$/.test(payload.currency.trim().toUpperCase())) fail("currency");
  for (const [field, value] of [
    ["totalValue", payload.totalValue],
    ["cash.availableToTrade", payload.cash.availableToTrade],
    ["cash.inPies", payload.cash.inPies],
    ["cash.reservedForOrders", payload.cash.reservedForOrders],
    ["investments.currentValue", payload.investments.currentValue],
    ["investments.realizedProfitLoss", payload.investments.realizedProfitLoss],
    ["investments.unrealizedProfitLoss", payload.investments.unrealizedProfitLoss],
  ]) {
    if (!money(value)) fail(field);
  }
  if (Number(payload.investments.currentValue) < 0) fail("investments.currentValue");
  const cash = Number(payload.cash.availableToTrade) + Number(payload.cash.inPies) +
    Number(payload.cash.reservedForOrders);
  if (!Number.isFinite(cash)) fail("cash");
  // Keep the original payload for source evidence; consumers normalize only
  // after every field they use has been checked.
  return payload;
}
