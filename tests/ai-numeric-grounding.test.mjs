import test from "node:test";
import assert from "node:assert/strict";
import {inspectFinancialNumberGrounding as inspect} from "../lib/server/ai-numeric-grounding.ts";

const fact=(detail,status="observed",id="cashflow")=>({id,title:"Testovací podklad",status,detail});
const evidence=[fact("Zůstatek 12 345,50 Kč. Nerealizovaný výsledek −85 Kč. Výnos 4,25 %. Rozdíl 2 procentní body. Hodnota 100 EUR."),
 fact("Nedoložená hodnota. Nepoužitelný údaj 987 Kč.","unavailable","missing")];
test("financial guard normalizes explicit amounts, signs, units and decimal formatting",()=>{
 for(const s of ["12\u00a0345,50 Kč","12345.5 CZK","-85 Kč","−85 CZK","4,250 %","2 procentní body","€100","100 EUR","Bez nových čísel."]){
   const result=inspect(s,evidence);assert.equal(result.passed,true,s);assert.equal(result.semanticVerified,false);
 }
});
test("unsupported amounts, currencies, sign changes and percentage points fail closed",()=>{
 for(const s of ["12 346 Kč","85 Kč","−4,25 %","2 %","4,25 procentní body","987 Kč","100 USD","5 EUR","12345,51 Kč","1 mil. Kč","2 tisíc Kč"]){
   const result=inspect(s,evidence);assert.equal(result.passed,false,s);assert.equal(result.semanticVerified,false);
 }
});
test("guard uses only supplied non-unavailable evidence and does not infer derived totals",()=>{
 assert.equal(inspect("300 Kč",[fact("100 Kč"),fact("200 Kč","attention","other")]).passed,false);
 assert.equal(inspect("200 Kč",[fact("200 Kč","attention")]).passed,true);
 assert.equal(inspect("200 Kč",[fact("200 Kč","unavailable")]).passed,false);
 assert.equal(inspect("1000 Kč",[fact("1 tisíc Kč")]).passed,false);
});
test("guard is lexical, not a financial meaning or completeness validator",()=>{
 const r=inspect("Zisk je 12 345,50 Kč.",evidence);
 assert.equal(r.passed,true);assert.equal(r.semanticVerified,false);
 assert.equal(inspect("Všechno je správně.",[]).checkedCount,0);
});
