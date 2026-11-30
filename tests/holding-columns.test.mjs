import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {HOLDING_COLUMNS,parseHoldingColumns,serverHoldingColumns,readHoldingColumns,saveHoldingColumns} from "../lib/shared/holding-columns.ts";
test("column preferences preserve defaults and discard unknown or duplicate IDs",()=>{
 assert.deepEqual(parseHoldingColumns(serverHoldingColumns()),[...HOLDING_COLUMNS]);
 assert.deepEqual(parseHoldingColumns("bad"),[...HOLDING_COLUMNS]);
 assert.deepEqual(parseHoldingColumns('["pnl","value","pnl","unknown"]'),["value","pnl"]);
 assert.deepEqual(parseHoldingColumns("[]"),[]);
});
test("column choices survive local storage write failure within a session",t=>{
 const fake=new EventTarget();
 fake.localStorage={getItem:()=>null,setItem:()=>{throw Error("quota");}};
 globalThis.window=fake;
 t.after(()=>delete globalThis.window);
 saveHoldingColumns(["value","pnl"]);
 assert.deepEqual(parseHoldingColumns(readHoldingColumns()),["value","pnl"]);
 fake.localStorage.setItem=()=>{};
 saveHoldingColumns([...HOLDING_COLUMNS]);
});
test("asset is always visible, optional headers and cells are paired and header sorting is accessible",()=>{
 const src=readFileSync(new URL("../components/holdings-explorer.tsx",import.meta.url),"utf8");
 for(const id of HOLDING_COLUMNS)assert.equal(src.split('hasColumn("'+id+'")').length-1,2,id);
 assert.ok(src.includes('sortHeader("Aktivum", "name", "name-desc")'));
 assert.ok(src.includes("aria-sort="));
 assert.ok(src.includes('sortHeader("P/L", "pnl-asc", "pnl-desc"'));
});
test("hidden amounts suppress quantity, percentages, meter and P/L tone in holdings explorer",()=>{
 const src=readFileSync(new URL("../components/holdings-explorer.tsx",import.meta.url),"utf8");
 assert.equal(src.split('hidden ? "••••••" : holding.quantity').length-1,2);
 assert.ok(src.includes('!hidden && totalKnownValue > 0'));
 assert.ok(src.includes('!hidden ? <div className="finance-meter'));
 assert.equal(src.split('hidden ? "text-[var(--muted)]" : pnlColor(holding.pnlCzk)').length-1,2);
 assert.ok(src.includes('hidden ? "text-[var(--muted)]" : pnlColor(group.pnlCzk)'));
 assert.ok(src.includes('displayMoney(group.pnlCzk,true)'));
 assert.ok(src.includes('!hidden ? <div><p className="text-[var(--muted)]">Podíl kladných hodnot'));
 assert.ok(src.includes('hidden ? "••••••" : equityShare'));
});
