import test from "node:test";
import assert from "node:assert/strict";
import { readDashboardLayout,saveDashboardLayout,normalizeDashboardLayout } from "../lib/shared/dashboard-layout.ts";
import { readDensity,writeDensity } from "../lib/shared/workspace-density.ts";

test("session fallback works when localStorage reads succeed but writes fail",t=>{
 const fake=new EventTarget();
 fake.localStorage={getItem:()=>null,setItem:()=>{throw Error("quota exceeded");}};
 globalThis.window=fake;
 t.after(()=>{delete globalThis.window;});
 writeDensity("compact");
 assert.equal(readDensity(),"compact");
 const layout={...normalizeDashboardLayout(null),columns:3,hidden:["activity"]};
 saveDashboardLayout(layout);
 assert.deepEqual(JSON.parse(readDashboardLayout()),layout);
 // Reset successful storage writes to leave no module-level fallback behind.
 fake.localStorage.setItem=()=>{};
 writeDensity("comfortable");
 saveDashboardLayout(normalizeDashboardLayout(null));
});
