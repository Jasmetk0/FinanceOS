import test from "node:test";
import assert from "node:assert/strict";
import {parseCsuAnnualCpi} from "../lib/shared/csu-annual-cpi-parser.mjs";

const asOf="2026-12-01";
// Reconstructed from the V121 diagnostic's projected public fields.
// Not a raw archived HTTP response.
function fixture(){
  return {
    class:"dataset",version:"2.0",source:"DataStat – databáze ČSÚ",
    updated:"2026-01-13T08:00Z",id:["Uz0","CasR","IndicatorType"],size:[1,29,1],
    dimension:{
      Uz0:{category:{index:{CZ:0}}},
      CasR:{category:{index:Object.fromEntries(Array.from({length:29},(_,i)=>[String(2025-i),i]))}},
      IndicatorType:{category:{index:{"6134J06":0},unit:{"6134J06":{symbol:"%",decimals:1}}}}
    },
    value:[2.5,2.4,10.7,15.1,3.8,3.2,2.8,2.1,2.5,0.7,0.3,0.4,1.4,3.3,1.9,1.5,1,6.3,2.8,2.5,1.9,2.8,0.1,1.8,4.7,3.9,2.1,10.7,8.5],
    status:{}
  };
}
test("annual CPI decodes observed reversed index into chronological years",()=>{
  const payload=fixture(),before=JSON.stringify(payload);
  const result=parseCsuAnnualCpi(payload,asOf);
  assert.equal(result.rows.length,29);
  assert.deepEqual(result.rows.slice(-6),[
    {year:2020,ratePct:3.2},{year:2021,ratePct:3.8},{year:2022,ratePct:15.1},
    {year:2023,ratePct:10.7},{year:2024,ratePct:2.4},{year:2025,ratePct:2.5}
  ]);
  assert.deepEqual(result.rows[0],{year:1997,ratePct:8.5});
  assert.equal(result.selection,"CEN0101HT01");
  assert.equal(result.updated,"2026-01-13T08:00Z");
  assert.equal(JSON.stringify(payload),before);
});
test("annual CPI rejects unsupported schema, units, identities and ambiguous cells",()=>{
  const mutations=[
    p=>{p.version="1.0";},
    p=>{p.source="Other";},
    p=>{p.id.reverse();},
    p=>{p.size[0]=2;},
    p=>{p.dimension.Uz0.category.index={SK:0};},
    p=>{p.dimension.IndicatorType.category.index={"6134J05":0};},
    p=>{p.dimension.IndicatorType.category.unit["6134J06"].symbol="index";},
    p=>{p.dimension.CasR.category.index["2024"]=0;},
    p=>{delete p.dimension.CasR.category.index["2024"];},
    p=>{p.dimension.CasR.category.index["2024"]=29;},
    p=>{p.dimension.CasR.category.index["2026"]=p.dimension.CasR.category.index["2025"];delete p.dimension.CasR.category.index["2025"];},
    p=>{p.value[0]=null;},
    p=>{p.value[0]="2.5";},
    p=>{p.value[0]=Infinity;},
    p=>{p.value[0]=-100;},
    p=>{p.value[0]=2.55;},
    p=>{p.value.pop();},
    p=>{p.status={"0":"flagged"};},
    p=>{p.updated="2026-02-30T08:00Z";}
  ];
  for(const mutate of mutations){
    const payload=fixture();mutate(payload);
    assert.throws(()=>parseCsuAnnualCpi(payload,asOf),/Invalid or unsupported/);
  }
  assert.throws(()=>parseCsuAnnualCpi(fixture(),"2026-01-12"));
  assert.throws(()=>parseCsuAnnualCpi(fixture(),"2026-02-30"));
});
test("annual CPI uses cell indices, allows negative and zero rates",()=>{
  const payload=fixture();
  payload.value[0]=-0.5;payload.value[1]=0;
  const rows=parseCsuAnnualCpi(payload,asOf).rows;
  assert.deepEqual(rows.slice(-2),[{year:2024,ratePct:0},{year:2025,ratePct:-0.5}]);
});
