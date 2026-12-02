import test from "node:test";
import assert from "node:assert/strict";
import {calculateDietzReport} from "../lib/shared/portfolio-dietz.ts";
import {portfolioCorrelationMatrix} from "../lib/shared/portfolio-correlation.ts";
const date=i=>new Date(Date.UTC(2025,0,3)+i*7*86400000).toISOString().slice(0,10);
function series(id,returns){
 let p=100;
 const weeklyQuotes=[{date:date(0),levelCzk:p}];
 returns.forEach((r,i)=>{p*=1+r;weeklyQuotes.push({date:date(i+1),levelCzk:p});});
 return {id,name:id,basis:"price",weeklyQuotes};
}
const moves=Array.from({length:32},(_,i)=>i%2?.02:-.01);
const a=series("a",moves),b=series("b",moves.map(r=>-r)),flat=series("flat",moves.map(()=>0));
const report=calculateDietzReport(a.weeklyQuotes.map(p=>({date:p.date,valueCzk:p.levelCzk})),[]);
const near=(a,b)=>{assert.notEqual(a,null);assert.ok(Math.abs(a-b)<1e-9);};
test("shared complete sample yields symmetric positive and negative correlations",()=>{
 const m=portfolioCorrelationMatrix(report,[a,b]);
 assert.equal(m.count,32);assert.equal(m.skippedGaps,0);
 near(m.cells[0][1],1);near(m.cells[0][2],-1);near(m.cells[2][1],-1);
 assert.deepEqual(m.cells.map((r,i)=>r[i]),[1,1,1]);
 assert.equal(m.cells[0][2],m.cells[2][0]);
});
test("missing Friday removes both adjacent weeks from every pair without bridging",()=>{
 const m=portfolioCorrelationMatrix(report,[a,{...b,weeklyQuotes:b.weeklyQuotes.filter(p=>p.date!==date(10))}]);
 assert.equal(m.count,30);assert.equal(m.skippedGaps,1);near(m.cells[0][1],1);near(m.cells[1][2],-1);
});
test("constant series has no defined correlation including diagonal",()=>{
 const m=portfolioCorrelationMatrix(report,[a,flat]);
 assert.equal(m.cells[2][2],null);assert.equal(m.cells[0][2],null);near(m.cells[0][1],1);
});
test("small sample and invalid linked chain produce no numerical correlations",()=>{
 const m=portfolioCorrelationMatrix(report,[{...a,weeklyQuotes:a.weeklyQuotes.slice(0,26)}]);
 assert.equal(m.count,25);assert.ok(m.reason);assert.ok(m.cells.flat().every(v=>v===null));
 assert.equal(portfolioCorrelationMatrix({...report,linkedPct:null},[a]),null);
});
test("invalid dates, duplicate IDs and invalid Friday levels fail closed",()=>{
 assert.throws(()=>portfolioCorrelationMatrix(report,[a,a]));
 assert.throws(()=>portfolioCorrelationMatrix(report,[{...a,weeklyQuotes:[...a.weeklyQuotes,a.weeklyQuotes[0]]}]));
 assert.throws(()=>portfolioCorrelationMatrix(report,[{...a,weeklyQuotes:[{date:"2025-02-30",levelCzk:100}]}]));
 assert.throws(()=>portfolioCorrelationMatrix(report,[{...a,weeklyQuotes:[{date:date(0),levelCzk:0}]}]));
});
