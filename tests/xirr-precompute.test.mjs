import test from "node:test";
import assert from "node:assert/strict";
import { solveXirr } from "../lib/shared/xirr.ts";

// Frozen reference from buuk 95e99bc753667b28da384b34707fb6b27a91b037. Same financial methodology.
function xnpv(rate, flows) {
  if (!flows.length || rate <= -0.999999) return Number.NaN;
  const origin = flows[0].date.getTime();
  const yearMs = 365.2425 * 24 * 60 * 60 * 1000;

  return flows.reduce((sum, flow) => {
    const years = (flow.date.getTime() - origin) / yearMs;
    return sum + flow.amount / Math.pow(1 + rate, years);
  }, 0);
}

function referenceXirr(flows) {
  const valid = flows
    .filter(
      (flow) =>
        Number.isFinite(flow.amount) &&
        !Number.isNaN(flow.date.getTime()) &&
        flow.amount !== 0,
    )
    .sort((a, b) => a.date.getTime() - b.date.getTime());

  if (
    valid.length < 2 ||
    !valid.some((flow) => flow.amount < 0) ||
    !valid.some((flow) => flow.amount > 0)
  ) {
    return null;
  }

  let low = -0.9999;
  let high = 10;
  let lowValue = xnpv(low, valid);
  let highValue = xnpv(high, valid);

  for (let expansion = 0; expansion < 8 && lowValue * highValue > 0; expansion += 1) {
    high *= 5;
    highValue = xnpv(high, valid);
  }

  if (
    !Number.isFinite(lowValue) ||
    !Number.isFinite(highValue) ||
    lowValue * highValue > 0
  ) {
    return null;
  }

  for (let iteration = 0; iteration < 120; iteration += 1) {
    const mid = (low + high) / 2;
    const value = xnpv(mid, valid);
    if (!Number.isFinite(value)) return null;
    if (Math.abs(value) < 0.0001) return mid;

    if (lowValue * value <= 0) {
      high = mid;
      highValue = value;
    } else {
      low = mid;
      lowValue = value;
    }
  }

  return (low + high) / 2;
}


const day=86400000;
const origin=Date.UTC(2020,0,1);
const flow=(d,amount)=>({date:new Date(origin+d*day),amount});

test("positive and negative simple returns remain exactly equal to reference",()=>{
  for(const ending of [1100,800,1000,1,1000000]){
    const flows=[flow(0,-1000),flow(365,ending)];
    assert.equal(solveXirr(flows),referenceXirr(flows));
  }
  assert.ok(Math.abs(solveXirr([flow(0,-1000),flow(365,1100)])-0.1)<0.001);
});

test("reference parity covers no solution, invalid data, repeated dates and multiple signs",()=>{
  for(const flows of [
    [],[flow(0,-1)],[flow(0,-100),flow(365,-100)],
    [flow(0,-100),flow(0,50)],
    [flow(0,-100),flow(100,300),flow(365,-220)],
    [flow(365,150),flow(0,-100),flow(365,20),flow(0,-20)],
    [flow(0,-100),flow(100,NaN),{date:new Date(NaN),amount:20},flow(365,110)],
    [flow(0,-100),flow(365,0),flow(365,80)],
  ]) assert.equal(solveXirr(flows),referenceXirr(flows));
});

test("250 deterministic unsorted cash-flow scenarios preserve exact solver output",()=>{
  let state=123456;
  const next=()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state;};
  for(let n=0;n<250;n++){
    const flows=Array.from({length:5+next()%100},()=>flow(next()%1000,(next()%200000-100000)/100));
    flows.push(flow(0,-1000),flow(1300,10000));
    assert.equal(solveXirr(flows),referenceXirr(flows),"scenario "+n);
  }
});

test("large repeated timestamps preserve exact rounding and do not mutate inputs",()=>{
  const flows=Array.from({length:25000},(_,i)=>flow(Math.floor(i/100),-1-(i%10)/100));
  flows.push(flow(365,30000));
  const before=flows.map(f=>[f.date.getTime(),f.amount]);
  assert.equal(solveXirr(flows),referenceXirr(flows));
  assert.deepEqual(flows.map(f=>[f.date.getTime(),f.amount]),before);
});

test("dates are evaluated exactly once per flow, even with repeated root iterations",()=>{
  let reads=0;
  const flows=Array.from({length:1000},(_,i)=>({
    date:{getTime(){reads++;return origin+Math.floor(i/20)*day;}},
    amount:-10,
  }));
  flows.push({date:{getTime(){reads++;return origin+365*day;}},amount:11500});
  const result=solveXirr(flows);
  assert.ok(result!==null);
  assert.equal(reads,flows.length);
});


test("zero-duration XIRR is undefined even when cash flows exactly offset",()=>{
  const balanced=[flow(0,-100),flow(0,100)];
  assert.notEqual(referenceXirr(balanced),null,"Legacy solver returned an arbitrary root");
  assert.equal(solveXirr(balanced),null);
  assert.equal(solveXirr([flow(0,100),flow(0,-100),flow(365,0)]),null);
  assert.equal(solveXirr([flow(0,-100),flow(0,50)]),null);
  assert.equal(solveXirr([flow(0,-100),flow(0,40),flow(0,60)]),null);
  assert.equal(solveXirr([flow(0,-100),flow(365,110)]),referenceXirr([flow(0,-100),flow(365,110)]));
});
