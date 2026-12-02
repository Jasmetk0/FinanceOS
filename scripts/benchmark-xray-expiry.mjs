import assert from "node:assert/strict";

/** Separate browser storage, all issuer and live position requests mocked.
 * No changes to the benchmark database or actual upstream requests. */
export async function checkXRayExpiry(browser,base){
 const context=await browser.newContext({locale:"cs-CZ",viewport:{width:1440,height:1000}});
 const page=await context.newPage();
 const errors=[];page.on("pageerror",error=>errors.push(error.message));
 const DAY=86400000,now=Date.now(),stamp=ms=>new Date(ms).toISOString(),day=ms=>stamp(ms).slice(0,10);
 const A="IE00BK5BQT80",B="IE00B3YLTY66";
 const holding=(isin,symbol)=>({id:isin,symbol,name:symbol,isin,assetClass:"etf",valueCzk:1000,quantity:1,provider:"trading212",accountName:"Synthetic account",canonicalKey:null,updatedAt:stamp(now)});
 const holdings=[holding(A,"VWCE"),holding(B,"SPYI")];
 const freshness={status:"disconnected",checkedAt:stamp(now),oldestPositionUpdateAt:stamp(now),newestPositionUpdateAt:stamp(now),positionsCount:2,connections:[]};
 const row=(isin,symbol,weight,at)=>({fundIsin:isin,fundSymbol:isin===A?"VWCE":"SPYI",securitySymbol:symbol,securityName:symbol,securityIsin:null,kind:"stock",weightPct:weight,asOf:day(at),source:"Synthetic issuer"});
 const a=row(A,"AAA",40,now-59*DAY),b=row(B,"BBB",50,now);
 const status=(r,at,cached=false)=>({isin:r.fundIsin,symbol:r.fundSymbol,status:"ok",asOf:r.asOf,fetchedAt:stamp(at),cached,holdings:1});
 let phase="initial",requests=0;
 const reply=(rows,funds)=>({rows,funds,unsupported:[],ok:funds.filter(f=>f.status==="ok").length,supportedTotal:funds.length,refreshedAt:stamp(now)});
 try{
   await context.route("**/*",route=>{
     const url=new URL(route.request().url());
     if(url.origin!==base)return route.abort();
     if(url.pathname==="/api/xray/live"){
       if(route.request().method()!=="GET")return route.fulfill({status:403,body:"Unexpected broker sync"});
       return route.fulfill({json:{holdings,freshness}});
     }
     if(url.pathname==="/api/xray/auto"){
       requests++;
       if(phase==="outage")return route.fulfill({status:503,json:{error:"Synthetic outage"}});
       if(phase==="regression"){
         const older=row(A,"OLD",10,now-60*DAY);
         return route.fulfill({json:reply([older,b],[status(older,now),status(b,now)])});
       }
       if(phase==="recovery"){
         const fresh=row(A,"NEW",60,now+2*DAY);
         return route.fulfill({json:reply([fresh,b],[status(fresh,now+2*DAY),status(b,now)])});
       }
       return route.fulfill({json:reply([a,b],[status(a,now-59*DAY,true),status(b,now)])});
     }
     return route.continue();
   });
   await page.clock.setFixedTime(new Date(now));
   assert.ok((await page.goto(base+"/xray",{waitUntil:"load",timeout:60000}))?.ok());
   const panel=page.locator("#xray-auto-sync");
   const refresh=panel.getByRole("button",{name:"↻ Znovu stáhnout složení ETF",exact:true});
   const details=panel.getByText(/Stav a přesná data zdrojů ETF/);
   await refresh.waitFor({state:"visible"});
   await details.click();
   const fundA=panel.locator('[data-issuer-coverage="'+A+'"]');
   const fundB=panel.locator('[data-issuer-coverage="'+B+'"]');
   const totals=page.getByRole("region",{name:"Stav Portfolio X-Ray",exact:true});
   const checkTotals=async(mapped,unmapped)=>{
     for(const [key,value] of [["Zkoumané investice",2000],["Identifikovaná expozice",mapped],["Nerozložená část",unmapped]]){
       const cell=totals.locator('[data-xray-metric="'+key+'"] [data-xray-value]');
       const rendered=new Intl.NumberFormat("cs-CZ",{maximumFractionDigits:0}).format(value)+" Kč";
       await cell.getByText(rendered,{exact:true}).or(cell.filter({hasText:rendered})).first().waitFor({state:"visible"});
       assert.equal(Number((await cell.innerText()).replace(/[^\d]/g,"")),value);
     }
   };
   await fundA.getByText(/Serverová cache ·/).waitFor({state:"visible"});
   await checkTotals(900,1100);
   phase="regression";
   await refresh.click();
   await fundA.getByText(/Nově stažená data starší než záloha/).waitFor({state:"visible"});
   assert.equal(await fundA.locator("[data-issuer-used-date]").innerText(),a.asOf);
   await checkTotals(900,1100);
   phase="outage";
   await refresh.click();
   await panel.getByText(/Synthetic outage/).waitFor({state:"visible"});
   await checkTotals(900,1100);
   const requestCount=requests;
   await page.clock.setFixedTime(new Date(now+2*DAY));
   await page.evaluate(()=>window.dispatchEvent(new Event("focus")));
   await fundA.getByText(/Lokální záloha složení ETF vypršela/).waitFor({state:"visible"});
   assert.equal(await fundA.locator("[data-issuer-used-date]").innerText(),"neuvedeno");
   assert.equal(await fundB.locator("[data-issuer-used-date]").innerText(),b.asOf);
   await checkTotals(500,1500);
   assert.equal(requests,requestCount,"Expiry must not request issuer data");
   phase="recovery";
   await refresh.click();
   await fundA.getByText(/Zdroj funkční ·/).waitFor({state:"visible"});
   assert.equal(await fundA.locator("[data-issuer-used-date]").innerText(),day(now+2*DAY));
   await checkTotals(1100,900);
   assert.equal(errors.length,0,errors.join("; "));
   return {syntheticOnly:true,regressionRetained:true,outageRetained:true,expiryRecalculated:true,denominatorPreserved:true,recovered:true};
 }finally{await context.close();}
}
