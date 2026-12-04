import test from "node:test";
import assert from "node:assert/strict";
import {parseAnnualReportFilter,annualReportExportHref} from "../lib/shared/annual-report-filter.ts";
const parse=s=>parseAnnualReportFilter(new URLSearchParams(s));
test("default full scope and exact selected filters",()=>{
 assert.deepEqual(parse(""),{year:null,provider:null});
 assert.deepEqual(parse("year=all&provider=all"),{year:null,provider:null});
 assert.deepEqual(parse("year=2026&provider=trading212"),{year:2026,provider:"trading212"});
 assert.equal(annualReportExportHref("2026","trading212"),"/api/export/annual-report?year=2026&provider=trading212");
 assert.equal(annualReportExportHref("all","all"),"/api/export/annual-report");
});
test("reject ambiguous or malformed scope rather than broaden export",()=>{
 for(const s of ["year=","year=1899","year=2026.0","year=2026&year=all","provider=","provider=a%0Ab","provider=a&provider=b","unknown=1"])assert.equal(parse(s),null,s);
});
