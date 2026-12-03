import test from "node:test";
import assert from "node:assert/strict";
import {validateAuditEvidence,productionGate} from "../scripts/dependency-security-gate.mjs";
const fixture=(findings={})=>{
 const counts={info:0,low:0,moderate:0,high:0,critical:0,total:0};
 for(const value of Object.values(findings)){counts[value.severity]++;counts.total++;}
 return {auditReportVersion:2,vulnerabilities:findings,metadata:{vulnerabilities:counts}};
};
test("read-only gate distinguishes production high/critical from lower findings",()=>{
 for(const [severity,pass] of [["info",true],["low",true],["moderate",true],["high",false],["critical",false]]){
  const report=fixture({example:{severity,via:[{url:"DO_NOT_EXPORT"}]}});
  const result=validateAuditEvidence(report,1);
  assert.equal(productionGate(result),pass);
  assert.deepEqual(result.findings,[{name:"example",severity}]);
  assert.ok(!JSON.stringify(result).includes("DO_NOT_EXPORT"));
 }
 assert.equal(productionGate(validateAuditEvidence(fixture(),0)),true);
});
test("registry errors, missing evidence, count mismatches and exit inconsistencies fail closed",()=>{
 for(const report of [null,{}, {error:{code:"E503"}}, {...fixture(),auditReportVersion:1}, {...fixture(),vulnerabilities:[]}, {...fixture(),metadata:{}}])
  assert.throws(()=>validateAuditEvidence(report,0));
 const mismatch=fixture({example:{severity:"high"}});
 mismatch.metadata.vulnerabilities.high=0;
 mismatch.metadata.vulnerabilities.low=1;
 assert.throws(()=>validateAuditEvidence(mismatch,1));
 const invalid=fixture();
 invalid.metadata.vulnerabilities.total=1;
 assert.throws(()=>validateAuditEvidence(invalid,1));
 assert.throws(()=>validateAuditEvidence(fixture(),1));
 assert.throws(()=>validateAuditEvidence(fixture({example:{severity:"high"}}),0));
 assert.throws(()=>validateAuditEvidence(fixture(),null));
 assert.throws(()=>validateAuditEvidence(fixture(),2));
});
