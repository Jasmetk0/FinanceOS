export type DatedCashFlow = { date: Date; amount: number };
type PreparedFlow = { years: number; amount: number };
const YEAR_MS = 365.2425 * 24 * 60 * 60 * 1000;

/** Compensated discounted sum of normalized, dated net flows. */
function xnpv(rate: number, flows: PreparedFlow[]): number {
  if (!flows.length || rate <= -0.999999) return Number.NaN;
  let sum = 0, correction = 0;
  const base = 1 + rate;
  for (const flow of flows) {
    const term = flow.amount / Math.pow(base, flow.years);
    const next = sum + term;
    correction += Math.abs(sum) >= Math.abs(term)
      ? (sum - next) + term : (term - next) + sum;
    sum = next;
  }
  return sum + correction;
}

/** Preserve the 365.2425-day basis and bounded root-selection policy.
 * Cash-flow size must not change the required accuracy of the returned rate. */
export function solveXirr(flows: DatedCashFlow[]): number | null {
  const valid = flows
    .map(flow => ({ time: flow.date.getTime(), amount: flow.amount }))
    .filter(flow => Number.isFinite(flow.amount) && Number.isFinite(flow.time) && flow.amount !== 0)
    .sort((a,b) => a.time - b.time);
  if (valid.length < 2) return null;

  let scale = 0;
  for (const flow of valid) scale = Math.max(scale, Math.abs(flow.amount));
  // Net same-time movements before root solving. Exact cancelling deposits
  // and withdrawals identify no annual return, even across several dates.
  // Normalization avoids overflow and compensation retains small movements
  // alongside much larger amounts.
  const dated: Array<{ time: number; amount: number }> = [];
  let time = valid[0].time, sum = 0, correction = 0;
  const finish = () => {
    const amount = sum + correction;
    if (amount !== 0) dated.push({time, amount});
  };
  for (const flow of valid) {
    if (flow.time !== time) {
      finish();
      time = flow.time; sum = 0; correction = 0;
    }
    const amount = flow.amount / scale;
    const next = sum + amount;
    correction += Math.abs(sum) >= Math.abs(amount)
      ? (sum - next) + amount : (amount - next) + sum;
    sum = next;
  }
  finish();
  if (dated.length < 2 || !dated.some(flow => flow.amount < 0) ||
      !dated.some(flow => flow.amount > 0)) return null;

  const origin = dated[0].time;
  const prepared = dated.map(flow => ({ years: (flow.time - origin) / YEAR_MS, amount: flow.amount }));
  let low = -0.9999;
  let high = 10;
  let lowValue = xnpv(low, prepared);
  let highValue = xnpv(high, prepared);
  const sameSign = (a: number,b: number) => Math.sign(a) === Math.sign(b);

  for (let expansion = 0; expansion < 8 && sameSign(lowValue, highValue); expansion += 1) {
    high *= 5;
    highValue = xnpv(high, prepared);
  }
  if (!Number.isFinite(lowValue) || !Number.isFinite(highValue) || sameSign(lowValue, highValue)) return null;
  if (lowValue === 0) return low;
  if (highValue === 0) return high;

  for (let iteration = 0; iteration < 120; iteration += 1) {
    const mid = (low + high) / 2;
    const value = xnpv(mid, prepared);
    if (!Number.isFinite(value)) return null;
    // Terminate on rate precision, never an absolute currency residual.
    if (value === 0 || mid === low || mid === high ||
        high - low <= 1e-10 * Math.max(1, Math.abs(mid))) return mid;
    if (!sameSign(lowValue, value)) {
      high = mid;
    } else {
      low = mid;
      lowValue = value;
    }
  }
  return (low + high) / 2;
}
