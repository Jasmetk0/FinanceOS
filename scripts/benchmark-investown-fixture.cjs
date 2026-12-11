"use strict";
// Test-only current/historical FX, isolated to the disposable Investown profile.
function fixtureResponse(url, asOf) {
  if (url.origin !== "https://www.cnb.cz") throw Error("Unexpected synthetic Investown FX host");
  if (url.pathname.endsWith("/daily.txt")) {
    return new Response("Fixture fixing\nCountry|Currency|Amount|Code|Rate\nEMU|euro|1|EUR|25\nUSA|dollar|1|USD|20");
  }
  if (url.pathname.endsWith("/year.txt") && url.searchParams.get("year") === asOf.slice(0, 4)) {
    const [year, month, day] = asOf.split("-");
    return new Response("Date|1 EUR|1 USD\n" + day + "." + month + "." + year + "|25|20");
  }
  throw Error("Unexpected synthetic Investown FX endpoint");
}
module.exports = { fixtureResponse };
if (process.env.FINANCEOS_DATA_DIR?.includes("financeos-bench-investown-")) {
  const original = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = new URL(typeof input === "string" || input instanceof URL ? String(input) : input.url);
    if (url.protocol === "http:" && url.hostname === "127.0.0.1") return original(input, init);
    return fixtureResponse(url, process.env.FINANCEOS_BENCHMARK_CALENDAR_ISO.slice(0, 10));
  };
}
