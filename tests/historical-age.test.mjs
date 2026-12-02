import test from "node:test";
import assert from "node:assert/strict";
import {historicalAge,buildHistoricalAgePoints,historicalGoalContext} from "../lib/shared/historical-age.ts";
const asOf="2026-12-01",birth="2004-12-20";
const point=(date,value,complete=true,knownProviders=["a"])=>({date,total:{valueCzk:value,profitCzk:null,returnPct:null},coverage:{complete,knownProviders,missingProviders:[]}});
test("historical age uses calendar birthday and rejects pre-birth/future/invalid dates",()=>{
 assert.equal(historicalAge(birth,"2025-12-19",asOf),20);
 assert.equal(historicalAge(birth,"2025-12-20",asOf),21);
 assert.equal(historicalAge("2000-02-29","2025-02-28",asOf),25);
 for(const d of ["2004-12-19","2026-12-02","2026-02-30"])assert.equal(historicalAge(birth,d,asOf),null);
 assert.equal(historicalAge(null,asOf,asOf),null);
});
test("last covered point of each attained age only, including genuine zero",()=>{
 const points=[point("2025-12-20",10),point("2025-12-19",0),point("2026-11-30",100),point("2026-12-01",1000,false),point("2026-11-29",null),point("2027-01-01",10000),point("2025-12-18",12),point("2026-11-30",500,true,[])];
 assert.deepEqual(buildHistoricalAgePoints(birth,asOf,points),[{age:20,date:"2025-12-19",valueCzk:0,knownProviderCount:1},{age:21,date:"2026-11-30",valueCzk:100,knownProviderCount:1}]);
 assert.deepEqual(buildHistoricalAgePoints(null,asOf,points),[]);
});
test("saved real goal context stays separate from nominal history and has no default rates",()=>{
 const goal={targetAge:40,targetMonthlyIncomeCzk:50000,withdrawalRatePct:3};
 assert.deepEqual(historicalGoalContext(birth,goal,asOf),{targetAge:40,targetDate:"2044-12-20",targetCapitalTodayCzk:20000000,targetReachedByCalendar:false});
 assert.equal(historicalGoalContext(birth,{...goal,withdrawalRatePct:null},asOf).targetCapitalTodayCzk,null);
 assert.equal(historicalGoalContext(birth,{...goal,targetAge:20},asOf).targetReachedByCalendar,true);
 assert.equal(historicalGoalContext(birth,{...goal,targetAge:null},asOf),null);
});
