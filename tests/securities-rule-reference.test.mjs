import test from "node:test";
import assert from "node:assert/strict";
import {securitiesRuleReference,compareRecordedAnniversary} from "../lib/shared/securities-rule-reference.ts";
test("reviewed snapshots do not extrapolate or silently reuse newer law",()=>{
 assert.equal(securitiesRuleReference(2025).timeTestCapCzk,40000000);
 assert.equal(securitiesRuleReference(2026).timeTestCapCzk,null);
 for(const year of [2024,2027,NaN])assert.equal(securitiesRuleReference(year),null);
 assert.equal(securitiesRuleReference(2026).annualProceedsLimitCzk,100000);
});
test("anniversary comparison uses calendar dates, strict boundary and leap-day review",()=>{
 assert.equal(compareRecordedAnniversary("2023-03-01","2026-02-28",2026),"before");
 assert.equal(compareRecordedAnniversary("2023-03-01","2026-03-01",2026),"boundary");
 assert.equal(compareRecordedAnniversary("2023-03-01","2026-03-02",2026),"after");
 assert.equal(compareRecordedAnniversary("2020-02-29","2023-03-02",2023),"unknown");
 assert.equal(compareRecordedAnniversary("2024-02-29","2026-03-01",2026),"before");
 assert.equal(compareRecordedAnniversary("2020-02-30","2026-03-02",2026),"unknown");
});
