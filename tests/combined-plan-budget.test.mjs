import test from "node:test";
import assert from "node:assert/strict";
import {summarizeCombinedPlan,simulateCombinedGoalBudget,compareCombinedFundingOrders,compareFireContributionWithPlan} from "../lib/shared/combined-plan-budget.ts";
const p=(start,amountCzk)=>({assetId:"a",label:"A",frequency:"daily",start,amountCzk});
const library={version:1,records:[{id:"g",name:"Goal",deadline:"2028-02-01",targetCzk:50000,reservedCzk:0,monthlyCzk:2000}]};
test("combined full months respect leap days, phase changes and inclusive goal deadline",()=>{
 const phases=[p("2027-01-01",250),p("2028-02-01",260),p("2028-03-01",0)];
 const before=JSON.stringify({phases,library});
 const r=summarizeCombinedPlan(phases,library,"2027-12-15",9000);
 assert.equal(r.rows.length,12);
 assert.deepEqual(r.rows.slice(0,3),[
 {month:"2028-01",dcaCzk:7750,goalsCzk:2000,totalCzk:9750,budgetRemainingCzk:-750},
 {month:"2028-02",dcaCzk:7540,goalsCzk:2000,totalCzk:9540,budgetRemainingCzk:-540},
 {month:"2028-03",dcaCzk:0,goalsCzk:0,totalCzk:0,budgetRemainingCzk:9000},
 ]);
 assert.equal(r.dcaCzk,15290);assert.equal(r.goalsCzk,4000);assert.equal(r.totalCzk,19290);
 assert.equal(r.peakMonthlyCzk,9750);assert.equal(r.overBudgetMonths,2);
 assert.equal(JSON.stringify({phases,library}),before);
});
test("combined plan spans two calendar years and distinguishes absent and zero budget",()=>{
 const phases=[p("2026-01-01",100)];
 const empty={version:1,records:[]};
 const r=summarizeCombinedPlan(phases,empty,"2026-11-30");
 assert.equal(r.rows[0].month,"2026-12");assert.equal(r.rows.at(-1).month,"2027-11");
 assert.equal(r.rows[0].budgetRemainingCzk,null);
 assert.equal(r.totalCzk,36500);
 assert.equal(summarizeCombinedPlan(phases,empty,"2026-11-30",0).overBudgetMonths,12);
 assert.equal(summarizeCombinedPlan(phases,empty,"2026-02-30",0),null);
 assert.equal(summarizeCombinedPlan(phases,empty,"2026-11-30",-1),null);
 assert.equal(summarizeCombinedPlan([...phases,...phases],empty,"2026-11-30"),null);
 assert.deepEqual(summarizeCombinedPlan([],empty,"2200-12-31").rows,[]);
});

test("DCA-first scenario allocates only residual by priority, deadline and target",()=>{
 const phases=[p("2027-01-01",250),p("2028-02-01",260),p("2028-03-01",0)];
 const goals={version:1,records:[
  {id:"low",name:"Low",priority:"low",deadline:"2028-03-01",targetCzk:10000,reservedCzk:0,monthlyCzk:2000},
  {id:"high",name:"High",priority:"high",deadline:"2028-02-01",targetCzk:3000,reservedCzk:1000,monthlyCzk:2000}
 ]};
 const before=JSON.stringify({phases,goals});
 const r=simulateCombinedGoalBudget(phases,goals,"2027-12-15",9000);
 assert.deepEqual(r.months.slice(0,3),[
  {month:"2028-01",dcaPlannedCzk:7750,dcaFundedCzk:7750,dcaShortfallCzk:0,goalsFundedCzk:1250,unusedCzk:0},
  {month:"2028-02",dcaPlannedCzk:7540,dcaFundedCzk:7540,dcaShortfallCzk:0,goalsFundedCzk:1460,unusedCzk:0},
  {month:"2028-03",dcaPlannedCzk:0,dcaFundedCzk:0,dcaShortfallCzk:0,goalsFundedCzk:2000,unusedCzk:7000}
 ]);
 assert.equal(r.goals[0].id,"high");assert.equal(r.goals[0].totalAllocatedCzk,2000);assert.equal(r.goals[0].remainingCzk,0);
 assert.equal(r.goals[1].totalAllocatedCzk,2710);
 assert.equal(r.goalsFundedCzk,4710);
 assert.ok(r.months.every(m=>Math.round((m.dcaFundedCzk+m.goalsFundedCzk+m.unusedCzk)*100)===900000));
 assert.equal(JSON.stringify({phases,goals}),before);
});
test("DCA shortage never borrows from other months or allocates nonexistent cash",()=>{
 const r=simulateCombinedGoalBudget([p("2026-01-01",250)],library,"2026-11-30",1000);
 assert.equal(r.dcaShortfallMonths,12);assert.equal(r.goalsFundedCzk,0);assert.equal(r.unusedCzk,0);
 assert.equal(r.dcaShortfallCzk,79250);
 assert.equal(simulateCombinedGoalBudget([],library,"2026-11-30",-1),null);
 assert.equal(simulateCombinedGoalBudget([],library,"2026-11-30",NaN),null);
 assert.equal(simulateCombinedGoalBudget([],library,"2026-11-30",0).goalsFundedCzk,0);
 assert.deepEqual(simulateCombinedGoalBudget([],library,"2200-12-31",1000).months,[]);
});

test("FIRE comparison never adds contributions to the combined plan or nets monthly shortages",()=>{
 const summary=summarizeCombinedPlan([p("2027-01-01",250),p("2028-02-01",260),p("2028-03-01",0)],library,"2027-12-15",9000);
 const before=JSON.stringify(summary);
 const r=compareFireContributionWithPlan(summary,7600,25);
 assert.equal(r.rows.length,12);
 assert.deepEqual(r.rows.slice(0,3),[
 {month:"2028-01",fireContributionCzk:7600,dcaCzk:7750,differenceCzk:150,additionalIfSamePurposeCzk:0},
 {month:"2028-02",fireContributionCzk:7600,dcaCzk:7540,differenceCzk:-60,additionalIfSamePurposeCzk:60},
 {month:"2028-03",fireContributionCzk:7600,dcaCzk:0,differenceCzk:-7600,additionalIfSamePurposeCzk:7600}
 ]);
 assert.equal(r.fireContributionCzk,91200);assert.equal(r.dcaCzk,15290);
 assert.equal(r.additionalIfSamePurposeCzk,76060);assert.equal(r.monthsBelowAssumption,11);
 assert.equal(JSON.stringify(summary),before);
 assert.deepEqual(compareFireContributionWithPlan(summary,7600,0).rows,[]);
 assert.equal(compareFireContributionWithPlan(summary,-1,25),null);
 assert.equal(compareFireContributionWithPlan(summary,7600,1.5),null);
});

test("goal-first and DCA-first scenarios conserve every monthly budget and expose the tradeoff",()=>{
 const phases=[p("2027-01-01",250)];
 const goals={version:1,records:[{id:"g",name:"Goal",priority:"high",deadline:"2027-02-01",targetCzk:3000,reservedCzk:0,monthlyCzk:2000}]};
 const before=JSON.stringify({phases,goals});
 const r=compareCombinedFundingOrders(phases,goals,"2026-12-01",8000);
 assert.deepEqual(r.dcaFirst.months[0],{month:"2027-01",dcaPlannedCzk:7750,dcaFundedCzk:7750,dcaShortfallCzk:0,goalsFundedCzk:250,unusedCzk:0});
 assert.deepEqual(r.goalsFirst.months[0],{month:"2027-01",dcaPlannedCzk:7750,dcaFundedCzk:6000,dcaShortfallCzk:1750,goalsFundedCzk:2000,unusedCzk:0});
 assert.equal(r.dcaFirst.goalsFundedCzk,1250);
 assert.equal(r.goalsFirst.goalsFundedCzk,3000);
 assert.equal(r.delta.goalsFundedCzk,1750);
 assert.equal(r.delta.dcaShortfallCzk,1750);
 for(const strategy of [r.dcaFirst,r.goalsFirst]){
   assert.ok(strategy.months.every(m=>Math.round((m.dcaFundedCzk+m.goalsFundedCzk+m.unusedCzk)*100)===800000));
   assert.ok(strategy.months.every(m=>m.dcaFundedCzk<=m.dcaPlannedCzk));
 }
 assert.deepEqual(compareCombinedFundingOrders(phases,goals,"2026-12-01",20000).delta,{goalsFundedCzk:0,dcaShortfallCzk:0,unusedCzk:0});
 assert.equal(simulateCombinedGoalBudget(phases,goals,"2026-12-01",8000,"unknown"),null);
 assert.equal(JSON.stringify({phases,goals}),before);
});

test("deadline outcomes distinguish observed shortfalls, completion, expired goals and beyond-horizon goals",()=>{
 const goals={version:1,records:[
  {id:"done",name:"Already funded",deadline:"2028-01-01",targetCzk:100,reservedCzk:100,monthlyCzk:0},
  {id:"now",name:"Due now",deadline:"2026-12-01",targetCzk:100,reservedCzk:25,monthlyCzk:100},
  {id:"past",name:"Expired",deadline:"2026-11-30",targetCzk:200,reservedCzk:0,monthlyCzk:100},
  {id:"past-done",name:"Expired but covered",deadline:"2026-11-30",targetCzk:200,reservedCzk:200,monthlyCzk:0},
  {id:"high",name:"High",priority:"high",deadline:"2027-01-01",targetCzk:3000,reservedCzk:0,monthlyCzk:3000},
  {id:"future",name:"Future",deadline:"2028-01-01",targetCzk:100000,reservedCzk:0,monthlyCzk:1000},
 ]};
 const r=compareCombinedFundingOrders([p("2027-01-01",250)],goals,"2026-12-01",10000);
 const by=(model,id)=>model.goals.find(g=>g.id===id);
 assert.equal(by(r.dcaFirst,"high").deadlineShortfallCzk,750);
 assert.equal(by(r.dcaFirst,"high").status,"deadline-shortfall");
 assert.equal(by(r.goalsFirst,"high").completionDate,"2027-01-01");
 assert.equal(by(r.goalsFirst,"high").deadlineShortfallCzk,0);
 assert.equal(by(r.goalsFirst,"high").status,"covered");
 assert.equal(by(r.dcaFirst,"now").deadlineShortfallCzk,75);
 assert.equal(by(r.dcaFirst,"past").deadlineShortfallCzk,null);
 assert.equal(by(r.dcaFirst,"past").status,"overdue-unfunded");
 assert.equal(by(r.dcaFirst,"past-done").status,"overdue-covered");
 assert.equal(by(r.dcaFirst,"future").deadlineShortfallCzk,null);
 assert.equal(by(r.dcaFirst,"future").status,"beyond-horizon");
 assert.equal(by(r.dcaFirst,"done").completionDate,"2026-12-01");
 assert.equal(by(r.dcaFirst,"done").status,"covered");
 assert.equal(r.dcaFirst.deadlineShortfallCount,2);
 assert.equal(r.dcaFirst.deadlineShortfallCzk,825);
 assert.equal(r.goalsFirst.deadlineShortfallCount,1);
 assert.equal(r.goalsFirst.deadlineShortfallCzk,75);
 assert.equal(r.goalsFirst.coveredGoalCount,2);
 assert.equal(r.goalsFirst.beyondHorizonCount,1);
});
test("last simulated month includes its deadline, but next month is not forecast",()=>{
 const goals={version:1,records:[
  {id:"a",name:"A",deadline:"2027-12-31",targetCzk:20000,reservedCzk:0,monthlyCzk:1000},
  {id:"b",name:"B",deadline:"2028-01-01",targetCzk:20000,reservedCzk:0,monthlyCzk:1000}
 ]};
 const r=simulateCombinedGoalBudget([],goals,"2026-12-01",2000);
 assert.equal(r.goals[0].deadlineShortfallCzk,8000);
 assert.equal(r.goals[1].deadlineShortfallCzk,null);
 assert.equal(r.goals[1].remainingCzk,8000);
});

test("multi-year horizons retain explicit phase changes and resolve later deadlines",()=>{
 const phases=[p("2027-01-01",100),p("2028-02-01",200),p("2029-01-01",0)];
 const goals={version:1,records:[{id:"g",name:"Later",deadline:"2028-12-31",targetCzk:24000,reservedCzk:0,monthlyCzk:1000}]};
 const before=JSON.stringify({phases,goals});
 const one=simulateCombinedGoalBudget(phases,goals,"2026-12-01",10000,"dca-first",12);
 const two=simulateCombinedGoalBudget(phases,goals,"2026-12-01",10000,"dca-first",24);
 assert.equal(one.goals[0].status,"beyond-horizon");
 assert.equal(two.goals[0].status,"covered");
 assert.equal(two.goals[0].completionDate,"2028-12-01");
 assert.equal(two.goals[0].deadlineShortfallCzk,0);
 assert.deepEqual(two.months.slice(0,12),one.months);
 assert.equal(two.months[13].dcaPlannedCzk,5800);
 assert.equal(two.months.length,24);
 const five=compareCombinedFundingOrders(phases,goals,"2026-12-01",10000,60);
 assert.equal(five.dcaFirst.months.length,60);
 assert.equal(five.goalsFirst.months[59].month,"2031-12");
 assert.equal(five.dcaFirst.months[24].dcaPlannedCzk,0);
 const summary=summarizeCombinedPlan(phases,goals,"2026-12-01",10000,60);
 assert.equal(compareFireContributionWithPlan(summary,2000,25).rows.length,12);
 assert.equal(JSON.stringify({phases,goals}),before);
});
test("extended horizons are bounded by calendar range and safe currency arithmetic",()=>{
 const empty={version:1,records:[]};
 for(const n of [0,61,1.5,NaN])assert.equal(summarizeCombinedPlan([],empty,"2026-12-01",1000,n),null);
 assert.equal(summarizeCombinedPlan([],empty,"2200-10-01",1000,60).rows.length,2);
 assert.equal(summarizeCombinedPlan([],empty,"2200-12-31",1000,60).rows.length,0);
 const huge=Array.from({length:500},(_,i)=>({...p("2027-01-01",100000000),assetId:"a"+i}));
 assert.equal(summarizeCombinedPlan(huge,empty,"2026-12-01",1000,60),null);
});

test("budget growth compounds after twelve full months, not on January 1",()=>{
 const empty={version:1,records:[]};
 const phases=[p("2026-01-01",100)];
 const r=summarizeCombinedPlan(phases,empty,"2026-06-15",10000,36,2.5);
 assert.equal(r.rows[0].month,"2026-07");
 assert.equal(r.monthlyBudgetCzk[0],10000);
 assert.equal(r.monthlyBudgetCzk[11],10000);
 assert.equal(r.monthlyBudgetCzk[12],10250);
 assert.equal(r.monthlyBudgetCzk[24],10506.25);
 assert.equal(r.totalBudgetCzk,369075);
 assert.equal(r.rows[12].budgetRemainingCzk,7150);
 assert.equal(r.dcaCzk,summarizeCombinedPlan(phases,empty,"2026-06-15",10000,36,0).dcaCzk);
 const models=compareCombinedFundingOrders(phases,empty,"2026-06-15",10000,36,2.5);
 for(const model of [models.dcaFirst,models.goalsFirst]){
   assert.ok(model.months.every((m,i)=>Math.round((m.dcaFundedCzk+m.goalsFundedCzk+m.unusedCzk)*100)===Math.round(r.monthlyBudgetCzk[i]*100)));
 }
});
test("negative growth can reduce available funds; zero budget and missing budget stay distinct",()=>{
 const empty={version:1,records:[]};
 const phases=[p("2026-01-01",100)];
 const r=simulateCombinedGoalBudget(phases,empty,"2026-12-01",4000,"dca-first",24,-50);
 assert.equal(r.months[0].dcaFundedCzk,3100);
 assert.equal(r.months[12].dcaFundedCzk,2000);
 assert.equal(r.months[12].dcaShortfallCzk,1100);
 assert.equal(summarizeCombinedPlan([],empty,"2026-12-01",null,24,10).totalBudgetCzk,null);
 assert.equal(summarizeCombinedPlan([],empty,"2026-12-01",0,24,10).totalBudgetCzk,0);
 for(const growth of [-51,101,NaN,Infinity])assert.equal(summarizeCombinedPlan([],empty,"2026-12-01",1000,24,growth),null);
});
