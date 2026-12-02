import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

test("workspace theme benchmark targets completed investment page rather than streaming skeleton",()=>{
 const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
 const script=read("scripts/benchmark-workspace.mjs");
 assert.ok(read("app/investments/page.tsx").includes("<main data-finance-mask-investments"));
 assert.ok(read("app/loading.tsx").includes('<main aria-busy="true"'));
 assert.ok(script.includes('page.locator("main[data-finance-mask-investments]")'));
 assert.ok(script.includes('await investmentsPage.waitFor({state:"visible"})'));
 assert.ok(script.includes(`page.locator('main[aria-busy="true"]').waitFor({state:"detached"})`));
 assert.ok(!script.includes('page.locator("main").evaluate'));
});
