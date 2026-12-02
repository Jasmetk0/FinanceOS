import test from "node:test";
import assert from "node:assert/strict";
import {createChartDateIndex, seriesExtents} from "../lib/shared/chart-date-index.ts";
const points=values=>values.map((v,i)=>({date:String(v),i}));
const parse=Number;
test("exact, nearest, edge and midpoint lookup preserves earlier original index",()=>{
  const rows=points([0,5,10,20]);
  const index=createChartDateIndex(rows,parse);
  for(const [target,i] of [[-5,0],[0,0],[2.5,0],[3,1],[9,2],[15,2],[25,3]])
    assert.strictEqual(index.nearest(target),rows[i]);
  assert.equal(index.indexOf("5"),1);
  assert.equal(index.indexOf("missing"),-1);
  assert.equal(index.indexOf(null),-1);
});
test("duplicate dates and unsorted input retain first original point on ties",()=>{
  const rows=points([20,10,10,0]);
  const index=createChartDateIndex(rows,parse);
  assert.strictEqual(index.nearest(15),rows[0]);
  assert.strictEqual(index.nearest(5),rows[1]);
  assert.strictEqual(index.nearest(10),rows[1]);
  assert.equal(index.indexOf("10"),1);
  assert.deepEqual(rows.map(x=>x.date),["20","10","10","0"]);
});
test("indexed lookup matches reference scan on deterministic large series",()=>{
  const rows=points(Array.from({length:50000},(_,i)=>Math.floor(i/3)*2));
  let parses=0;
  const index=createChartDateIndex(rows,date=>{parses++;return +date;});
  for(let i=0;i<200;i++){
    const target=i*172.35;
    let nearest=rows[0];
    for(const row of rows)if(Math.abs(+row.date-target)<Math.abs(+nearest.date-target))nearest=row;
    assert.strictEqual(index.nearest(target),nearest);
  }
  assert.equal(parses,rows.length,"No per-pointer date parsing");
});
test("empty or invalid dates yield no lookup",()=>{
  assert.equal(createChartDateIndex([],parse).nearest(10),null);
  assert.equal(createChartDateIndex(points(["bad"]),parse).nearest(10),null);
  assert.equal(createChartDateIndex(points([1]),parse).nearest(NaN),null);
});
test("extents support 300k values without spreading arguments",()=>{
  const values=Array.from({length:300000},(_,i)=>i-1000);
  assert.deepEqual(seriesExtents(values),{min:-1000,max:298999});
  assert.deepEqual(seriesExtents([3,3]),{min:3,max:3});
});
