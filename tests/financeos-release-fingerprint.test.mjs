import test from "node:test";
import assert from "node:assert/strict";
import {fingerprintTreeEntries,diagnosticOnly} from "../scripts/financeos-release-fingerprint.mjs";
const blob=(path,hash="a",mode="100644")=>mode+" blob "+hash.repeat(40)+"\t"+path;
test("release fingerprint ignores only explicitly named diagnostic additions",()=>{
 const base=[blob("app/page.tsx"),blob("lib/server/db.ts")];
 const initial=fingerprintTreeEntries(base,base);
 const next=fingerprintTreeEntries([...base,...diagnosticOnly.map(p=>blob(p,"b"))].reverse(),base);
 assert.equal(initial.sha256,next.sha256);
 assert.equal(next.diagnosticFiles,diagnosticOnly.length);
 assert.equal(next.releaseFiles,2);
 for(const files of [[...base,blob("scripts/other-diagnostic.mjs")],[blob("app/page.tsx","b"),base[1]],[blob("app/page.tsx","a","100755"),base[1]],[base[0]]])
   assert.notEqual(fingerprintTreeEntries(files,base).sha256,initial.sha256);
 assert.throws(()=>fingerprintTreeEntries([...base,base[0]],base));
 assert.throws(()=>fingerprintTreeEntries(base,[...base,blob(diagnosticOnly[0])]));
});
