import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DASHBOARD_PANELS,normalizeDashboardLayout,parseDashboardLayout,moveDashboardPanel,toggleDashboardPanel,serverDashboardLayout } from "../lib/shared/dashboard-layout.ts";
test("defaults preserve all four panels and two columns; invalid preferences recover",()=>{
 const d=normalizeDashboardLayout(null);
 assert.deepEqual(d,{order:[...DASHBOARD_PANELS],hidden:[],columns:2});
 assert.deepEqual(parseDashboardLayout("not JSON"),d);
 assert.deepEqual(parseDashboardLayout(serverDashboardLayout()),d);
});
test("duplicate and unknown IDs are discarded; new panels are appended",()=>{
 assert.deepEqual(normalizeDashboardLayout({order:["activity","activity","unknown","accounts"],hidden:["history","history","alien"],columns:3}),
 {order:["activity","accounts","history","allocation"],hidden:["history"],columns:3});
});
test("moving and hiding panels is immutable; order survives visibility changes",()=>{
 const d=normalizeDashboardLayout(null);
 const moved=moveDashboardPanel(d,"accounts",-1);
 assert.deepEqual(moved.order,["accounts","history","allocation","activity"]);
 assert.strictEqual(moveDashboardPanel(moved,"accounts",-1),moved);
 const hidden=toggleDashboardPanel(moved,"accounts");
 assert.deepEqual(hidden.hidden,["accounts"]);
 assert.deepEqual(toggleDashboardPanel(hidden,"accounts"),moved);
 assert.deepEqual(d.order,[...DASHBOARD_PANELS]);
});
test("warnings, totals and quick navigation remain outside customizable workspace",()=>{
 const home=readFileSync(new URL("../app/page.tsx",import.meta.url),"utf8");
 const index=home.indexOf("<DashboardWorkspace");
 assert.ok(index>home.indexOf('label="Celkový majetek"'));
 assert.ok(index>home.indexOf('Některé údaje nemusí být aktuální'));
 assert.ok(index>home.indexOf("Nezařazená hodnota v provider datech"));
 assert.ok(index>home.indexOf('aria-label="Rychlé odkazy"'));
 const workspace=readFileSync(new URL("../components/dashboard-workspace.tsx",import.meta.url),"utf8");
 assert.ok(workspace.includes("aria-expanded={editing}"));
 assert.ok(workspace.includes("Obnovit výchozí rozložení"));
 assert.ok(workspace.includes("Obnovit panely"));
});
