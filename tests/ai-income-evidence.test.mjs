import test from "node:test";
import assert from "node:assert/strict";
import {buildIncomeAnalysis} from "../lib/shared/ai-income-evidence.ts";
import {incomeYtdWindows} from "../lib/shared/income-ytd.ts";
import {buildLocalQuestionHandoff,parseLocalAnalysis} from "../lib/shared/local-analysis.ts";
import {approvedModelHandoff,requestsIncomeAnalysis,requestsPortfolioAnalysis} from "../lib/server/model-approval.ts";
const asOf="2026-12-03",windows=incomeYtdWindows(asOf);
const row=(period,bucket,knownCzk,knownCount=1,missingCount=0,provider="PRIVATE_PROVIDER")=>({period,month:period==="current"?"2026-02":"2025-02",bucket,provider,knownCzk,knownCount,missingCount});
const payload={asOf,windows,rows:[row("previous","dividend",100),row("current","dividend",150),row("current","interest",0),row("previous","interest",0),row("current","withholding",-15),row("current","reward",500)],unassignedDates:[]};
test("income uses aligned YTD signed amounts, genuine zero, and separate withholding",()=>{
 const report=buildIncomeAnalysis(asOf,payload);
 assert.deepEqual(parseLocalAnalysis(report,report.schema),report);
 assert.throws(()=>parseLocalAnalysis(report));
 const [div,interest,tax]=report.findings;
 assert.equal(div.status,"observed");
 assert.match(div.detail,/Letos: 150,00 Kč/);assert.match(div.detail,/Loni: 100,00 Kč/);
 assert.match(div.detail,/Relativní změna: 50 %/);
 assert.match(div.detail,/2025-01-01 až 2025-12-03/);
 assert.equal(interest.status,"observed");assert.match(interest.detail,/Letos: 0,00 Kč/);
 assert.match(interest.detail,/Relativní změna není doložena/);
 assert.match(tax.detail,/Letos: -15,00 Kč/);assert.match(tax.detail,/Neodečítá se automaticky/);
 assert.ok(!JSON.stringify(report).includes("PRIVATE_PROVIDER"));assert.ok(!JSON.stringify(report).includes("500,00"));
});
test("missing amounts, undated entries and different providers block comparison without fabricating zero",()=>{
 const cases=[
  {...payload,rows:[row("current","dividend",150,1,1),row("previous","dividend",100)]},
  {...payload,unassignedDates:[{provider:"PRIVATE_PROVIDER",bucket:"dividend",count:2}]},
  {...payload,rows:[row("current","dividend",150),row("previous","dividend",100,1,0,"OTHER")]},
 ];
 for(const raw of cases){const f=buildIncomeAnalysis(asOf,raw).findings[0];assert.equal(f.status,"attention");assert.match(f.detail,/Srovnání změny není doloženo/);assert.doesNotMatch(f.detail,/Relativní změna: 50/);}
 const missing=buildIncomeAnalysis(asOf,{...payload,rows:[row("current","dividend",0,0,1)]}).findings[0];
 assert.equal(missing.status,"unavailable");assert.match(missing.detail,/Letos: částka nedoložena/);
 const empty=buildIncomeAnalysis(asOf,{...payload,rows:[]});assert.ok(empty.findings.every(f=>f.status==="unavailable"));
 for(const raw of [{...payload,rows:[...payload.rows,payload.rows[0]]},{...payload,asOf:"2026-01-01"},{...payload,rows:[row("current","dividend",1e100)]}]){
   assert.equal(buildIncomeAnalysis(asOf,raw).findings[0].status,"unavailable");
 }
});
test("income marker and exact current evidence are bound to consent",()=>{
 const report=buildIncomeAnalysis(asOf,payload),model="local:1";
 const handoff=buildLocalQuestionHandoff(report,"income","2026-12-03T10:00:00Z","Kolik dividend?");
 const body={model,confirmed:true,handoff:JSON.stringify(handoff,null,2)};
 assert.equal(requestsIncomeAnalysis(body),true);assert.equal(requestsPortfolioAnalysis(body),false);
 assert.deepEqual(approvedModelHandoff(body,model,report),handoff);
 assert.equal(approvedModelHandoff(body,model,buildIncomeAnalysis(asOf,{...payload,rows:[]})),null);
 assert.equal(buildLocalQuestionHandoff(report,"portfolio","2026-12-03T10:00:00Z"),null);
 assert.equal(approvedModelHandoff({...body,handoff:JSON.stringify({...handoff,reportSchema:"financeos-portfolio-analysis-v1"},null,2)},model,report),null);
});
