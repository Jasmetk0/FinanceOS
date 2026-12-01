/** Bundled, manually verified public Czech CPI reference, not a live feed.
 * ČSÚ, Inflation - types, definitions, tables, section 1 December column.
 * Annual average CPI (not December year-on-year CPI, nor HICP).
 * The 2025 annual value was published 2026-01-13. Conservatively expose the
 * entire bundled snapshot only from that date, not in historical replays. */
export const CZECH_ANNUAL_CPI_SOURCE={
  url:"https://csu.gov.cz/statistika/mira_inflace",
  dataset:"CEN0101H",
  indicator:"6134J06",
  availableFrom:"2026-01-13",
  verifiedOn:"2026-12-01",
  throughYear:2025,
} as const;
const rates=Object.freeze([
  Object.freeze({year:2020,ratePct:3.2}),
  Object.freeze({year:2021,ratePct:3.8}),
  Object.freeze({year:2022,ratePct:15.1}),
  Object.freeze({year:2023,ratePct:10.7}),
  Object.freeze({year:2024,ratePct:2.4}),
  Object.freeze({year:2025,ratePct:2.5}),
]);
export function availableCzechAnnualCpi(asOf:string){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(asOf))return [];
  const time=Date.parse(asOf+"T00:00:00Z");
  if(!Number.isFinite(time)||new Date(time).toISOString().slice(0,10)!==asOf||
     asOf<CZECH_ANNUAL_CPI_SOURCE.availableFrom)return [];
  return rates.filter(row=>row.year<Number(asOf.slice(0,4))).map(row=>({...row}));
}
