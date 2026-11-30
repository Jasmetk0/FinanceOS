export const PROFILES = Object.freeze({
  small: { accounts: 4, assets: 80, transactions: 2000, days: 730 },
  large: { accounts: 8, assets: 400, transactions: 50000, days: 1825 },
});
export function summarizeSamples(values) {
  if (!values.length || values.some(v => !Number.isFinite(v) || v < 0))
    throw new RangeError("Invalid benchmark samples");
  const ordered = [...values].sort((a,b)=>a-b);
  const mid = Math.floor(ordered.length/2);
  return { samples: values.length, min: ordered[0],
    median: ordered.length%2 ? ordered[mid] : (ordered[mid-1]+ordered[mid])/2,
    p95: ordered[Math.ceil(ordered.length*0.95)-1], max: ordered.at(-1) };
}
