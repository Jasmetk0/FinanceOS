import test from "node:test";
import assert from "node:assert/strict";
import {normalizeDcaPhases,previewDcaIndexation,parseDcaPhases,normalizeLiveCpiSource} from "../lib/shared/dca-calendar.ts";
import {validateInvestmentPlanSnapshot} from "../lib/shared/investment-plan-snapshot.ts";
const asOf="2026-12-01",start="2027-01-01";
const base={assetId:"a",label:"Test",start:"2026-01-01",frequency:"daily",amountCzk:260};
const source={kind:"czso-annual-cpi-live",year:2025,observedRatePct:2.5,selection:"CEN0101HT01",updated:"2026-01-13T08:00:00.000Z",verifiedAt:"2026-12-01T10:00:00.000Z"};
test("live CPI provenance and explicit preview survive canonical backup round-trip",()=>{
  const phase=previewDcaIndexation([base],"a",start,asOf,2.5,0.01,source);
  assert.equal(phase.amountCzk,266.5);
  assert.deepEqual(phase.indexation.source,source);
  const snapshot={version:1,dca:[base,phase],weights:[],budgets:[]};
  assert.deepEqual(validateInvestmentPlanSnapshot(JSON.parse(JSON.stringify(snapshot))),snapshot);
  assert.deepEqual(parseDcaPhases(JSON.stringify([phase])),[phase]);
  assert.deepEqual(normalizeDcaPhases([base]),[base]);
  const later=previewDcaIndexation([base,phase],"a","2028-01-01","2027-12-01",3,1,{kind:"manual"});
  assert.deepEqual(later.indexation.source,{kind:"manual"});
  assert.equal(phase.indexation.source.observedRatePct,2.5);
});
test("live CPI rejects mismatched rates, identities, future or invalid observation times",()=>{
  for(const s of [
    {...source,observedRatePct:2.4},{...source,year:2026},{...source,year:1996},
    {...source,selection:"CEN0101HT02"},{...source,extra:true},
    {...source,updated:"2026-02-30T08:00:00.000Z"},
    {...source,updated:"2026-12-02T08:00:00.000Z"},
    {...source,verifiedAt:"2026-12-02T10:00:00.000Z"},
    {...source,verifiedAt:"2026-01-01T10:00:00.000Z"},
    {...source,verifiedAt:"2026-12-01T10:00Z"}
  ]){
    assert.equal(normalizeLiveCpiSource(s,asOf,2.5),null);
    assert.equal(previewDcaIndexation([base],"a",start,asOf,2.5,0.01,s),null);
  }
  assert.equal(previewDcaIndexation([base],"a",start,asOf,4,0.01,source),null);
  const phase=previewDcaIndexation([base],"a",start,asOf,2.5,0.01,source);
  assert.throws(()=>validateInvestmentPlanSnapshot({version:1,dca:[base,{...phase,indexation:{...phase.indexation,source:{...source,observedRatePct:4}}}],weights:[],budgets:[]}),RangeError);
});
