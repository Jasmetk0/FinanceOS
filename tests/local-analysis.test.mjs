import test from "node:test";
import assert from "node:assert/strict";
import {analyzeLocalEvidence,formatLocalAnalysis} from "../lib/shared/local-analysis.ts";
const empty={holdingValuesCzk:[],accountCount:0,staleAccountCount:0,unreconciledAccountCount:0,unclassifiedFlowCount:0,performanceAccountCount:0,performanceStaleCount:0,recentMonths:[]};
test("local analysis distinguishes absent evidence from zero results",()=>{
 const report=analyzeLocalEvidence(empty);
 assert.equal(report.schema,"financeos-local-analysis-v1");
 assert.equal(report.findings.length,5);
 assert.ok(report.findings.every(f=>f.status==="unavailable"));
});
test("local analysis reports positive-position concentration and evidence warnings",()=>{
 const input={...empty,holdingValuesCzk:[50,30,20,-10,0],accountCount:3,staleAccountCount:1,
 unreconciledAccountCount:2,performanceAccountCount:2,performanceStaleCount:1,unclassifiedFlowCount:4,
 recentMonths:[{incomeCzk:100,giftsCzk:0,interestCzk:0,cashbackCzk:0,netCzk:25}]};
 const before=JSON.stringify(input);
 const report=analyzeLocalEvidence(input);
 const byId=Object.fromEntries(report.findings.map(f=>[f.id,f]));
 assert.equal(byId.concentration.status,"attention");assert.match(byId.concentration.detail,/50.*100/);
 assert.equal(byId.freshness.status,"attention");assert.match(byId.freshness.detail,/1 z 3/);
 assert.equal(byId.reconciliation.status,"attention");assert.equal(byId.performance.status,"attention");
 assert.equal(byId.cashflow.status,"observed");assert.match(byId.cashflow.detail,/25/);
 assert.equal(JSON.stringify(input),before);
});
test("no fabricated savings rate or concentration for invalid denominator",()=>{
 const report=analyzeLocalEvidence({...empty,holdingValuesCzk:[1,NaN],recentMonths:[{incomeCzk:0,giftsCzk:0,interestCzk:0,cashbackCzk:0,netCzk:-20}]});
 assert.equal(report.findings.find(f=>f.id==="concentration").status,"unavailable");
 assert.equal(report.findings.find(f=>f.id==="cashflow").status,"unavailable");
});

test("plain text report preserves calculated findings and discloses its scope",()=>{
 const report=analyzeLocalEvidence(empty);
 const text=formatLocalAnalysis(report,"2026-12-01T10:00:00Z");
 assert.ok(text.includes("2026-12-01T10:00:00.000Z"));
 for(const finding of report.findings){assert.ok(text.includes(finding.title));assert.ok(text.includes(finding.detail));}
 assert.match(text,/bez externího AI modelu/);
 assert.match(text,/osobní finanční informace/);
 assert.throws(()=>formatLocalAnalysis(report,"invalid"),RangeError);
});
