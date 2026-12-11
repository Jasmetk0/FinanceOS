"use strict";
// Test-only current/historical FX, isolated to the disposable Investown profile.
function fixtureResponse(url, asOf) {
  if (url.origin !== "https://www.cnb.cz") throw Error("Unexpected synthetic Investown FX host");
  if (url.pathname.endsWith("/daily.txt")) {
    return new Response("Fixture fixing\nCountry|Currency|Amount|Code|Rate\nEMU|euro|1|EUR|25\nUSA|dollar|1|USD|20");
  }
  if (url.pathname.endsWith("/year.txt")) {
    const previous = new Date(asOf + "T12:00:00Z");
    previous.setUTCDate(previous.getUTCDate() - 1);
    const points = [[previous.toISOString().slice(0, 10), "24|19"], [asOf, "25|20"]];
    const lines = points.filter(([day]) => day.slice(0, 4) === url.searchParams.get("year"))
      .map(([date, rates]) => {
        const [year, month, day] = date.split("-");
        return day + "." + month + "." + year + "|" + rates;
      });
    if (lines.length) return new Response("Date|1 EUR|1 USD\n" + lines.join("\n"));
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
