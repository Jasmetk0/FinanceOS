// Strict parser for the observed public DataStat CEN0101HT01 JSON-stat layout.
// Does not fetch, cache, apply rates, or accept unsupported/flagged cells.
// Fail closed if the provider changes its schema. asOf is a UTC calendar day.
export function parseCsuAnnualCpi(payload, asOf) {
  const fail=()=>{throw new Error("Invalid or unsupported ČSÚ annual CPI dataset");};
  const record=v=>v!==null&&typeof v==="object"&&!Array.isArray(v);
  const exact=(v,keys)=>record(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
  const array=(v,expected)=>Array.isArray(v)&&v.length===expected.length&&expected.every((x,i)=>v[i]===x);
  const validDay=v=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+"T00:00:00Z"))&&new Date(v+"T00:00:00Z").toISOString().slice(0,10)===v;
  if(!validDay(asOf)||!record(payload)||payload.class!=="dataset"||payload.version!=="2.0"||payload.source!=="DataStat – databáze ČSÚ")fail();
  if(!array(payload.id,["Uz0","CasR","IndicatorType"])||!Array.isArray(payload.size)||payload.size.length!==3||payload.size[0]!==1||payload.size[2]!==1)fail();
  const n=payload.size[1];
  if(!Number.isSafeInteger(n)||n<1||n>100||!exact(payload.dimension,payload.id))fail();
  const {Uz0,CasR,IndicatorType}=payload.dimension;
  if(!exact(Uz0?.category?.index,["CZ"])||Uz0.category.index.CZ!==0||!exact(IndicatorType?.category?.index,["6134J06"])||IndicatorType.category.index["6134J06"]!==0)fail();
  const unit=IndicatorType.category.unit?.["6134J06"];
  if(!record(unit)||unit.symbol!=="%"||unit.decimals!==1)fail();
  const updated=payload.updated;
  if(typeof updated!=="string"||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{3})?)?Z$/.test(updated)||!validDay(updated.slice(0,10))||!Number.isFinite(Date.parse(updated))||new Date(updated).toISOString().slice(0,16)!==updated.slice(0,16)||updated.slice(0,10)>asOf)fail();
  if(!record(payload.status)||Object.keys(payload.status).length!==0||!Array.isArray(payload.value)||payload.value.length!==n)fail();
  const index=CasR?.category?.index;
  if(!record(index)||Object.keys(index).length!==n)fail();
  const slots=new Set(),rows=[];
  for(const [key,slot] of Object.entries(index)){
    if(!/^\d{4}$/.test(key)||!Number.isSafeInteger(slot)||slot<0||slot>=n||slots.has(slot))fail();
    const year=Number(key),rate=payload.value[slot];
    if(year<1997||year>=Number(updated.slice(0,4))||typeof rate!=="number"||!Number.isFinite(rate)||rate<=-100||rate>1000||Math.abs(rate*10-Math.round(rate*10))>1e-8)fail();
    slots.add(slot);rows.push({year,ratePct:rate});
  }
  rows.sort((a,b)=>a.year-b.year);
  if(rows.some((row,i)=>row.year!==1997+i))fail();
  return {dataset:"CEN0101H",indicator:"6134J06",selection:"CEN0101HT01",updated,rows};
}
