import test from "node:test";
import assert from "node:assert/strict";
import {validateInvestmentPlanSnapshot} from "../lib/shared/investment-plan-snapshot.ts";
import {availableCzechAnnualCpi,CZECH_ANNUAL_CPI_SOURCE} from "../lib/shared/czech-annual-cpi.ts";
import {DCA_MAX_PROJECTION_CENTS,normalizeDcaPhases,parseDcaPhases,summarizeDcaPlans,previewDcaIndexation,dcaCalendar,projectDcaContributions,compareDcaBudgetGrowth,compareDcaPurchasingPower,exportDcaProjectionCsv} from "../lib/shared/dca-calendar.ts";
const p=(assetId,start,amountCzk,frequency="daily")=>({assetId,label:assetId,start,amountCzk,frequency});
test("summary adds exact planned instruments, excludes unrelated evidence and tracks missing months",()=>{
 const phases=[p("a","2027-01-01",260),p("b","2027-01-31",500,"monthly")];
 const evidence=[{assetId:"a",month:"2027-01",knownCzk:1000,buyCount:2,unpricedCount:1},{assetId:"c",month:"2027-01",knownCzk:999,buyCount:1,unpricedCount:0}];
 const d=summarizeDcaPlans(phases,2027,"2027-02-01",evidence);
 assert.equal(d.plannedCzk,100900);
 assert.equal(d.monthly[0].plannedCzk,8560);
 assert.equal(d.recordedCzk,1000);
 assert.equal(d.unpricedCount,1);
 assert.equal(d.dueMonthsWithoutPricedEvidence,2);
 assert.equal(d.assets.length,2);
});
test("empty or entirely missing evidence never becomes a recorded zero",()=>{
 const d=summarizeDcaPlans([p("a","2027-01-01",260)],2027,"2026-11-30",[]);
 assert.equal(d.recordedCzk,null);assert.equal(d.dueCzk,0);
 assert.equal(summarizeDcaPlans([],2027,"2026-11-30",[]).recordedCzk,null);
});
test("explicit future inflation preview creates 260 CZK phase without altering 250 CZK history",()=>{
 const phases=[p("a","2026-01-01",250)];
 const next=previewDcaIndexation(phases,"a","2027-01-01","2026-11-30",4,10);
 assert.deepEqual(next,p("a","2027-01-01",260));
 assert.equal(phases.length,1);
 assert.equal(dcaCalendar([...phases,next],"a",2026,"2026-11-30",[]).reduce((s,r)=>s+r.plannedCzk,0),91250);
 assert.equal(dcaCalendar([...phases,next],"a",2027,"2026-11-30",[]).reduce((s,r)=>s+r.plannedCzk,0),94900);
});
test("indexation rejects retrospective dates, conflicting phases, paused plans and invalid inputs",()=>{
 const phases=[p("a","2026-01-01",250),p("a","2028-01-01",300)];
 for(const args of [
 [phases,"a","2027-01-01","2026-11-30",4,1],
 [phases,"a","2028-01-01","2026-11-30",4,1],
 [[p("a","2026-01-01",0)],"a","2027-01-01","2026-11-30",4,1],
 [[p("a","2026-01-01",250)],"a","2026-11-30","2026-11-30",4,1],
 [[p("a","2026-01-01",250)],"a","2027-01-01","2026-11-30",NaN,1],
 [[p("a","2026-01-01",250)],"a","2027-01-01","2026-11-30",4,3],
 ])assert.equal(previewDcaIndexation(...args),null);
 assert.equal(previewDcaIndexation([p("a","2026-01-01",250)],"a","2027-01-01","2026-11-30",-2,1).amountCzk,245);
});

test("multi-year contribution projection respects future phases, leap years and pauses",()=>{
 const phases=[p("a","2026-01-01",250),p("a","2027-01-01",260),p("a","2029-01-01",0),p("b","2027-01-31",500,"monthly")];
 const before=JSON.stringify(phases);
 const rows=projectDcaContributions(phases,"2026-11-30",4);
 assert.deepEqual(rows,[
  {year:2026,annualCzk:91250,remainingCzk:7750,cumulativeCzk:7750},
  {year:2027,annualCzk:100900,remainingCzk:100900,cumulativeCzk:108650},
  {year:2028,annualCzk:101160,remainingCzk:101160,cumulativeCzk:209810},
  {year:2029,annualCzk:6000,remainingCzk:6000,cumulativeCzk:215810},
 ]);
 assert.equal(JSON.stringify(phases),before);
});
test("projection bounds, empty plan and inclusive as-of cutoff",()=>{
 assert.deepEqual(projectDcaContributions([],"2026-12-31",1),[{year:2026,annualCzk:0,remainingCzk:0,cumulativeCzk:0}]);
 assert.equal(projectDcaContributions([p("a","2026-01-01",250)],"2026-12-31",1)[0].remainingCzk,0);
 for(const args of [["2026-02-30",1],["2026-01-01",0],["2026-01-01",31],["2200-01-01",2]])
   assert.throws(()=>projectDcaContributions([], ...args),RangeError);
});

test("budget growth scenario compounds only future years without changing saved phases",()=>{
 const phases=[p("a","2026-01-01",250),p("a","2027-01-01",260),p("a","2029-01-01",0)];
 const projection=projectDcaContributions(phases,"2026-11-30",4);
 const original=JSON.stringify(projection);
 const result=compareDcaBudgetGrowth(projection,4);
 assert.deepEqual(result.map(r=>r.baseCzk),[7750,94900,95160,0]);
 assert.deepEqual(result.map(r=>r.scenarioCzk),[7750,98696,102925.06,0]);
 assert.equal(result.at(-1).differenceCzk,11561.06);
 assert.equal(JSON.stringify(projection),original);
 assert.ok(compareDcaBudgetGrowth(projection,0).every(r=>r.differenceCzk===0));
 assert.ok(compareDcaBudgetGrowth(projection,-4).at(-1).differenceCzk<0);
});
test("budget comparison rejects invalid horizons, rates and unsafe amounts",()=>{
 for(const rate of [NaN,Infinity,-11,11])assert.equal(compareDcaBudgetGrowth([{year:2026,remainingCzk:100}],rate),null);
 assert.equal(compareDcaBudgetGrowth([],0),null);
 assert.equal(compareDcaBudgetGrowth([{year:2026,remainingCzk:100},{year:2028,remainingCzk:100}],4),null);
 assert.equal(compareDcaBudgetGrowth([{year:2026,remainingCzk:-1}],4),null);
 assert.equal(compareDcaBudgetGrowth([{year:2026,remainingCzk:Number.MAX_SAFE_INTEGER}],4),null);
});

test("real contribution budget deflates each year separately; equal growth offsets inflation",()=>{
 const projection=[{year:2026,remainingCzk:10000},{year:2027,remainingCzk:10000},{year:2028,remainingCzk:10000}];
 const comparison=compareDcaBudgetGrowth(projection,4);
 const original=JSON.stringify(comparison);
 const real=compareDcaPurchasingPower(comparison,4);
 assert.deepEqual(real.map(r=>r.baseRealCzk),[10000,9615.38,9245.56]);
 assert.deepEqual(real.map(r=>r.scenarioRealCzk),[10000,10000,10000]);
 assert.equal(real.at(-1).baseRealCumulativeCzk,28860.94);
 assert.equal(real.at(-1).scenarioRealCumulativeCzk,30000);
 assert.equal(real.at(-1).differenceRealCzk,1139.06);
 assert.equal(JSON.stringify(comparison),original);
 const zero=compareDcaPurchasingPower(comparison,0);
 assert.equal(zero.at(-1).scenarioRealCumulativeCzk,comparison.at(-1).scenarioCumulativeCzk);
 assert.ok(compareDcaPurchasingPower(comparison,-2).at(-1).baseRealCumulativeCzk>30000);
});
test("real budget rejects invalid inflation and unsafe or incoherent annual inputs",()=>{
 const comparison=compareDcaBudgetGrowth([{year:2026,remainingCzk:100}],0);
 for(const rate of [NaN,Infinity,-11,21])assert.equal(compareDcaPurchasingPower(comparison,rate),null);
 assert.equal(compareDcaPurchasingPower([],2),null);
 assert.equal(compareDcaPurchasingPower([{...comparison[0],baseCzk:-1}],2),null);
 assert.equal(compareDcaPurchasingPower([{...comparison[0],scenarioCzk:Number.MAX_SAFE_INTEGER}],2),null);
 assert.equal(compareDcaPurchasingPower([comparison[0],{...comparison[0],year:2028}],2),null);
});

test("DCA CSV exports aggregate annual values and assumptions without instrument data",()=>{
 const phases=[{...p("private-id","2026-01-01",100,"monthly"),label:"=PRIVATE_LABEL"}];
 const projection=projectDcaContributions(phases,"2026-11-30",2);
 const csv=exportDcaProjectionCsv(projection,"2026-11-30",4,4);
 assert.ok(csv.startsWith("\uFEFFdatum_vyhledu_utc;cenovy_rok;rok;"));
 const lines=csv.slice(1).trimEnd().split("\r\n");
 assert.equal(lines.length,3);
 assert.equal(lines[0].split(";").length,16);
 assert.deepEqual(lines[1].split(";"),["2026-11-30","2026","2026","4","4","1200,00","100,00","100,00","100,00","100,00","0,00","100,00","100,00","100,00","100,00","0,00"]);
 assert.deepEqual(lines[2].split(";"),["2026-11-30","2026","2027","4","4","1200,00","1200,00","1248,00","1300,00","1348,00","48,00","1153,85","1200,00","1253,85","1300,00","46,15"]);
 assert.ok(!csv.includes("private-id")&&!csv.includes("PRIVATE_LABEL"));
 assert.equal(exportDcaProjectionCsv(projection,"2026-11-30",-2.5,0).split("\r\n")[1].split(";")[3],"-2,5");
});
test("DCA CSV rejects invalid assumptions, dates and mismatched totals",()=>{
 const projection=projectDcaContributions([p("a","2026-01-01",250)],"2026-11-30",2);
 for(const args of [[projection,"2025-11-30",4,4],[projection,"2026-02-30",4,4],[projection,"2026-11-30",NaN,4],[projection,"2026-11-30",4,21],[[],"2026-11-30",4,4]])
  assert.equal(exportDcaProjectionCsv(...args),null);
 assert.equal(exportDcaProjectionCsv([{...projection[0],cumulativeCzk:0},projection[1]],"2026-11-30",4,4),null);
});

test("extreme multi-year DCA refuses cumulative totals beyond cent precision",()=>{
 const phases=Array.from({length:500},(_,i)=>p("asset-"+i,"2026-01-01",100000000));
 const original=JSON.stringify(phases);
 const rows=projectDcaContributions(phases,"2026-01-01",2);
 // Independent integer-cents oracle: 364 remaining days, then 365 days.
 assert.equal(Math.round(rows[1].cumulativeCzk*100),729*500*10000000000);
 assert.throws(()=>projectDcaContributions(phases,"2026-01-01",3),/safe currency precision/);
 assert.equal(JSON.stringify(phases),original);
});
test("growth, real value and CSV share the conservative currency bound",()=>{
 const amount=(DCA_MAX_PROJECTION_CENTS+1)/100;
 assert.equal(compareDcaBudgetGrowth([{year:2026,remainingCzk:amount}],0),null);
 const nominal=compareDcaBudgetGrowth([{year:2026,remainingCzk:amount/2},{year:2027,remainingCzk:amount/3}],0);
 assert.ok(nominal);
 const exaggerated=[{...nominal[0],baseCzk:amount,scenarioCzk:amount}];
 assert.equal(compareDcaPurchasingPower(exaggerated,0),null);
 const projection=[{year:2026,annualCzk:amount,remainingCzk:1,cumulativeCzk:1}];
 assert.equal(exportDcaProjectionCsv(projection,"2026-01-01",0,0),null);
});

test("bundled Czech annual CPI uses completed-year averages without treating them as forecasts",()=>{
 assert.equal(CZECH_ANNUAL_CPI_SOURCE.indicator,"6134J06");
 assert.deepEqual(availableCzechAnnualCpi("2026-01-12"),[]);
 assert.deepEqual(availableCzechAnnualCpi("2026-02-30"),[]);
 const rates=availableCzechAnnualCpi("2026-01-13");
 assert.deepEqual(rates.map(r=>[r.year,r.ratePct]),[[2020,3.2],[2021,3.8],[2022,15.1],[2023,10.7],[2024,2.4],[2025,2.5]]);
 assert.equal(availableCzechAnnualCpi("2028-01-01").at(-1).year,2025);
 rates[0].ratePct=999;
 assert.equal(availableCzechAnnualCpi("2026-12-01")[0].ratePct,3.2);
 const phases=[p("a","2026-01-01",250)];
 const prior=JSON.stringify(phases);
 const rate=availableCzechAnnualCpi("2026-12-01").at(-1).ratePct;
 assert.equal(previewDcaIndexation(phases,"a","2027-01-01","2026-12-01",rate,0.01).amountCzk,256.25);
 assert.equal(JSON.stringify(phases),prior);
});

test("indexation provenance survives v1 backup normalization and preserves earlier phases",()=>{
 const base=p("a","2026-01-01",250);
 const source={kind:"czso-annual-cpi",year:2025,snapshot:"2020-2025"};
 const next=previewDcaIndexation([base],"a","2027-01-01","2026-12-01",2.5,0.01,source);
 assert.equal(next.amountCzk,256.25);
 assert.deepEqual(next.indexation,{baseStart:base.start,baseAmountCzk:250,ratePct:2.5,roundToCzk:0.01,asOf:"2026-12-01",source});
 const snapshot={version:1,dca:[base,next],weights:[],budgets:[]};
 assert.deepEqual(validateInvestmentPlanSnapshot(JSON.parse(JSON.stringify(snapshot))),snapshot);
 assert.deepEqual(parseDcaPhases(JSON.stringify([next])),[next]);
 assert.deepEqual(normalizeDcaPhases([base]),[base]);
 assert.equal(previewDcaIndexation([base,next],"a","2028-01-01","2027-12-01",3,1).indexation,undefined);
 const later=previewDcaIndexation([base,next],"a","2028-01-01","2027-12-01",3,1,{kind:"manual"});
 assert.equal(later.indexation.baseAmountCzk,256.25);
 assert.deepEqual(later.indexation.source,{kind:"manual"});
 const invalidPhases=[
   {...next,amountCzk:257},
   {...next,indexation:{...next.indexation,ratePct:4}},
   {...next,indexation:{...next.indexation,source:{...source,year:2026}}},
   {...next,indexation:{...next.indexation,asOf:"2026-01-12"}},
   {...next,indexation:{...next.indexation,extra:true}},
 ];
 for(const bad of invalidPhases){
   assert.throws(()=>validateInvestmentPlanSnapshot({...snapshot,dca:[base,bad]}),RangeError);
 }
 assert.equal(previewDcaIndexation([base],"a","2027-01-01","2026-12-01",4,1,source),null);
});
