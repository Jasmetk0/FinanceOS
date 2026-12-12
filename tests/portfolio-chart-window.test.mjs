import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import ts from "typescript";
import * as chartIndex from "../lib/shared/chart-date-index.ts";

// Render the actual component and its hooks. Only the expandable shell and
// the provider palette are replaced, so SVG and displayed amounts are tested.
const source = readFileSync(new URL("../components/portfolio-history-chart.tsx",import.meta.url),"utf8");
const {outputText}=ts.transpileModule(source+"\nexport {cashWindow,cashMetric,getPeriodStart,periodChange,buildPath,tickDate};", {
  fileName:"chart.tsx",compilerOptions:{target:ts.ScriptTarget.ES2023,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX},
});
const modules={
  "@/components/expandable-chart":{ExpandableChart:({children})=>children},
  "@/lib/provider-visuals":{providerLabel:s=>s,providerColor:s=>s==="kraken"?"#037":"#390"},
  "@/lib/shared/chart-date-index":chartIndex,
};
const requireModule=createRequire(import.meta.url);
const chart={};
new Function("exports","require",outputText)(chart,id=>modules[id]??requireModule(id));
const day=n=>"2026-03-"+String(n).padStart(2,"0");
const metric=(value,capital=100)=>({...chart.cashMetric(capital),valueCzk:value,profitCzk:value===null?null:value-capital});
const point=(n,value,capital)=>({date:day(n),total:metric(value,capital),providers:{kraken:metric(value,capital)},
  coverage:{complete:value!==null,missingProviders:[],knownProviders:["kraken"]}});
function render(defaultMetric) {
  const data={providers:["kraken"],points:[point(1,110),point(2,null),point(3,240,200),point(5,250,200)],
    cashFlows:[{date:day(1),totalCzk:100,providers:{kraken:100},performanceComplete:true},
      {date:day(3),totalCzk:200,providers:{kraken:200},performanceComplete:true}],
    coverage:{status:"partial",totalPointCount:4,completePointCount:3}};
  return renderToStaticMarkup(createElement(chart.PortfolioHistoryChart,{data,defaultMetric}));
}

test("actual portfolio SVG leaves missing market dates open and shows isolated observations",()=>{
  for(const mode of ["value","profit"]) {
    const markup=render(mode);
    const path=markup.match(/<path d="([^"]*)" fill="none" stroke="#037" stroke-width="2"/)?.[1];
    assert.ok(path,markup.slice(-1500));
    assert.equal(path.match(/M/g).length,3);
    assert.ok(!path.includes("L"));
    assert.ok(markup.includes('stroke-linecap="round"'));
  }
});

test("Trading and crypto deposits are steps through the end of the window, including inactive periods",()=>{
  const svg=render("contributions");
  assert.match(svg,/M82\.00,([\d.]+)l0,0 L529\.00,\1 L529\.00,([\d.]+) L976\.00,\2/);
  const a=point(1,null,100),b=point(4,null,300);
  assert.deepEqual(chart.cashWindow([a,b],day(2),day(3),["kraken"]).map(x=>[x.date,x.total.contributedCzk]),
    [[day(2),100],[day(3),100]]);
  assert.deepEqual(chart.cashWindow([a,b],day(4),day(5),["kraken"]).map(x=>[x.date,x.total.contributedCzk]),
    [[day(4),300],[day(5),300]]);
  assert.deepEqual(chart.cashWindow([a,b],day(5),day(2),["kraken"]),[]);
});

test("interpolated axis labels round to the nearest UTC date across midnight, DST and leap days",()=>{
  for (const [from,to] of [["2024-02-28","2024-02-29"],["2026-03-29","2026-03-30"],
      ["2026-10-25","2026-10-26"],["2026-12-31","2027-01-01"]]) {
    const start=Date.parse(from+"T00:00:00Z");
    assert.equal(chart.tickDate(start),from);
    assert.equal(chart.tickDate(start+43_199_999),from);
    assert.equal(chart.tickDate(start+43_200_000),to);
    assert.equal(chart.tickDate(start+86_400_000),to);
  }
});

test("month-end and leap windows clamp in UTC, including the first day's gain",()=>{
  assert.equal(chart.getPeriodStart("1M","2026-03-31"),"2026-02-28");
  assert.equal(chart.getPeriodStart("1Y","2024-02-29"),"2023-02-28");
  assert.equal(chart.getPeriodStart("YTD","2026-03-31"),"2026-01-01");
  const points=[point(1,110),point(2,225,200),point(3,240,200)];
  assert.equal(chart.periodChange(points,day(2),day(3)),30);
  assert.equal(chart.periodChange(points,day(2),day(2)),15);
  assert.equal(chart.periodChange(points,day(1),day(3)),null);
  assert.equal(chart.periodChange(points,day(2),day(4)),null);
  assert.equal(chart.periodChange([point(1,null),point(2,220)],day(2),day(2)),null);
});
