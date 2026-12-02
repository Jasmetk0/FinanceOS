import assert from "node:assert/strict";
import {performance} from "node:perf_hooks";
export async function checkRiskWorkers(page,base){
 const response=await page.goto(base+"/simulator/risk",{waitUntil:"load",timeout:60000});
 assert.ok(response?.ok(),"Risk simulator page failed");
 const form=page.locator("section").filter({has:page.getByRole("heading",{name:"Životní plán a statistické předpoklady",exact:true})});
 const fill=(label,value)=>form.locator("label").filter({hasText:label}).locator("input").fill(String(value));
 await fill("Celkový horizont",2);
 await fill("Začátek čerpání za",1);
 await fill("Počet náhodných průběhů",100);
 await fill("Měsíční čerpání v dnešních Kč",0);
 const start=performance.now();
 const [first]=await Promise.all([
   page.waitForEvent("worker",{timeout:30000}),
   form.getByRole("button",{name:"Spustit Monte Carlo",exact:true}).click()
 ]);
 await page.getByText("Uhrazení všech výběrů",{exact:true}).waitFor({state:"visible",timeout:30000});
 const funding=await page.getByText("Uhrazení všech výběrů",{exact:true}).locator("..").innerText();
 assert.match(funding,/100\s*%/);
 assert.equal(await form.getByRole("alert").count(),0);
 const monteCarloMs=performance.now()-start;
 const start2=performance.now();
 const [second]=await Promise.all([
   page.waitForEvent("worker",{timeout:30000}),
   page.getByRole("button",{name:"Najít potřebný vklad",exact:true}).click()
 ]);
 await page.getByText("Potřebný počáteční vklad",{exact:true}).waitFor({state:"visible",timeout:30000});
 assert.notEqual(first,second);
 assert.equal(await page.getByRole("button",{name:"Zrušit výpočet",exact:true}).count(),0);
 const contributionMs=performance.now()-start2;
 const fire=page.locator("[data-fire-scenario-comparison]");
 for(const name of ["Parallel A","Parallel B"]){
   await fire.getByPlaceholder("Např. vyšší pravidelné vklady").fill(name);
   await fire.getByRole("button",{name:/^Uložit aktuální variantu/}).click();
 }
 let workerStarts=0;
 const countWorker=()=>workerStarts++;
 page.on("worker",countWorker);
 const start3=performance.now();
 try{
   await fire.getByRole("button",{name:"Porovnat FIRE scénáře",exact:true}).click();
   await fire.getByRole("heading",{name:"Medián kapitálu v dnešní kupní síle",exact:true}).waitFor({state:"visible",timeout:30000});
   assert.equal(workerStarts,2);
   assert.equal(await fire.getByRole("alert").count(),0);
 }finally{page.off("worker",countWorker);}
 const scenarioMs=performance.now()-start3;
 const crisis=page.locator("[data-retirement-crisis-comparison]");
 await crisis.getByRole("button",{name:"Propad na začátku čerpání",exact:true}).click();
 let crisisWorkerStarts=0;
 const countCrisisWorker=()=>crisisWorkerStarts++;
 page.on("worker",countCrisisWorker);
 const start4=performance.now();
 try{
   await crisis.getByRole("button",{name:"Porovnat s krizemi a bez nich",exact:true}).click();
   await crisis.getByRole("heading",{name:"Medián kapitálu v dnešní kupní síle",exact:true}).waitFor({state:"visible",timeout:30000});
   assert.equal(crisisWorkerStarts,2);
   assert.equal(await crisis.getByRole("alert").count(),0);
   assert.equal(await crisis.getByRole("button",{name:"Zrušit výpočet",exact:true}).count(),0);
 }finally{page.off("worker",countCrisisWorker);}
 return {monteCarloWorker:true,contributionWorker:true,parallelScenarioWorkers:workerStarts,parallelCrisisWorkers:crisisWorkerStarts,monteCarloMs,contributionMs,scenarioMs,crisisMs:performance.now()-start4};
}
