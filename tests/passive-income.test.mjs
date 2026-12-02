import test from "node:test";
import assert from "node:assert/strict";
import {parseIncomeYield,passiveIncomeAtPoint,passiveIncomeMilestones} from "../lib/simulator/passive-income.ts";
import {simulate,SIMULATOR_DEFAULTS} from "../lib/simulator/engine.ts";
test("yield assumptions distinguish blank, invalid and genuine zero",()=>{
 for(const raw of [""," ","Infinity","-1","101","NaN"])assert.equal(parseIncomeYield(raw),null);
 assert.equal(parseIncomeYield("0"),0);assert.equal(parseIncomeYield("2.5"),2.5);
});
test("nominal and real income use the same projected capital without additional growth",()=>{
 const point={month:120,nominalCzk:2000000,realCzk:1000000};
 const row=passiveIncomeAtPoint(point,3,50000,4);
 assert.equal(row.annualNominal,60000);assert.equal(row.monthlyNominal,5000);
 assert.equal(row.annualReal,30000);assert.equal(row.monthlyReal,2500);
 assert.equal(row.remainingReal,47500);assert.equal(row.monthlyWithdrawalReal,1000000*.04/12);
 assert.equal(row.capitalNeededReal,20000000);
 assert.equal(passiveIncomeAtPoint(point,0,50000,4).capitalNeededReal,null);
 assert.equal(passiveIncomeAtPoint(point,0,0,4).capitalNeededReal,0);
 assert.equal(passiveIncomeAtPoint(point,-1,50000,4),null);
 assert.equal(passiveIncomeAtPoint({...point,realCzk:Infinity},3,50000,4),null);
});
test("milestones are bounded, distinct and reuse existing forecast without mutation",()=>{
 const forecast=simulate(SIMULATOR_DEFAULTS,120);
 const before=JSON.stringify(forecast);
 const rows=passiveIncomeMilestones(forecast.points,35);
 assert.deepEqual(rows.map(p=>p.month),[0,35,120]);
 for(const row of rows)passiveIncomeAtPoint(row,2,50000,3);
 assert.equal(JSON.stringify(forecast),before);
 assert.deepEqual(passiveIncomeMilestones(forecast.points,999).map(p=>p.month),[0,120]);
 assert.deepEqual(passiveIncomeMilestones([],0),[]);
});
