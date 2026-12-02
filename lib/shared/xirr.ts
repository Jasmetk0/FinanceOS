export type DatedCashFlow = { date: Date; amount: number };
type PreparedFlow = { years: number; amount: number };
const YEAR_MS = 365.2425 * 24 * 60 * 60 * 1000;

/**
 * Dates and elapsed years are independent of the trial discount rate.
 * Compute them once. Reuse the divisor for adjacent flows with identical
 * timestamps, but deliberately keep original addition order and amounts:
 * grouping their amounts could change floating-point rounding or roots.
 */
function xnpv(rate: number, flows: PreparedFlow[]): number {
  if (!flows.length || rate <= -0.999999) return Number.NaN;
  let sum = 0;
  let previousYears = Number.NaN;
  let divisor = Number.NaN;
  const base = 1 + rate;
  for (const flow of flows) {
    if (flow.years !== previousYears) {
      previousYears = flow.years;
      divisor = Math.pow(base, flow.years);
    }
    sum += flow.amount / divisor;
  }
  return sum;
}

/** Preserve FinanceOS's existing 365.2425-day basis and bounded root-selection policy, except for undefined zero-duration returns. */
export function solveXirr(flows: DatedCashFlow[]): number | null {
  const valid = flows
    .map(flow => ({ time: flow.date.getTime(), amount: flow.amount }))
    .filter(flow => Number.isFinite(flow.amount) && !Number.isNaN(flow.time) && flow.amount !== 0)
    .sort((a,b) => a.time - b.time);
  if (valid.length < 2 || !valid.some(flow => flow.amount < 0) ||
      !valid.some(flow => flow.amount > 0)) return null;

  // With no elapsed time, discounted cash flow is constant for every rate.
  // Even a perfectly balanced sum does not identify a unique annual return.
  if (valid[0].time === valid[valid.length - 1].time) return null;

  const origin = valid[0].time;
  const prepared = valid.map(flow => ({ years: (flow.time - origin) / YEAR_MS, amount: flow.amount }));
  let low = -0.9999;
  let high = 10;
  let lowValue = xnpv(low, prepared);
  let highValue = xnpv(high, prepared);

  for (let expansion = 0; expansion < 8 && lowValue * highValue > 0; expansion += 1) {
    high *= 5;
    highValue = xnpv(high, prepared);
  }
  if (!Number.isFinite(lowValue) || !Number.isFinite(highValue) || lowValue * highValue > 0) return null;

  for (let iteration = 0; iteration < 120; iteration += 1) {
    const mid = (low + high) / 2;
    const value = xnpv(mid, prepared);
    if (!Number.isFinite(value)) return null;
    if (Math.abs(value) < 0.0001) return mid;
    if (lowValue * value <= 0) {
      high = mid;
    } else {
      low = mid;
      lowValue = value;
    }
  }
  return (low + high) / 2;
}
