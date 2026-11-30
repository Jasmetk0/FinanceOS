import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { normalizeDensity, serverDensity, readDensity } from "../lib/shared/workspace-density.ts";

test("workspace density defaults to the existing appearance and accepts only known values",()=>{
  assert.equal(serverDensity(),"comfortable");
  assert.equal(readDensity(),"comfortable");
  assert.equal(normalizeDensity("compact"),"compact");
  for(const value of [null,undefined,"","COMPACT","unknown",{},true])
    assert.equal(normalizeDensity(value),"comfortable");
});

test("desktop density is accessible, scoped, and leaves mobile and values unchanged",()=>{
  const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
  const shell=read("components/app-shell.tsx");
  assert.ok(shell.includes("data-workspace-density={density}"));
  assert.ok(shell.includes('aria-pressed={density === "compact"}'));
  assert.ok(shell.includes("useSyncExternalStore(subscribeDensity, readDensity, serverDensity)"));
  const css=read("app/globals.css").split("/* Opt-in desktop density.")[1];
  assert.ok(css.includes("@media (min-width: 1024px)"));
  assert.ok(css.includes('[data-workspace-density="compact"] .finance-stat'));
  assert.ok(!/display:\s*none|visibility:\s*hidden|font-size:/.test(css));
  assert.ok(read("components/ui.tsx").includes("finance-surface-body"));
});
