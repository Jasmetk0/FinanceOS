// Additional training-only paraphrases; no evaluation items are copied.
import {pathToFileURL} from "node:url";
import {multiMetricFixture} from "./build-ai-multimetric.mjs";
import {validLocalQuestion} from "../lib/shared/local-analysis.ts";

const extra={
 budget:[
 ["Jaká suma se mi přičetla na příjmové straně se všemi složkami?",["gross"]],
 ["Sečti dohromady příjmové položky včetně těch mimořádných.",["gross"]],
 ["Kolik dělá příjmová složka bez bonusů?",["income"]],
 ["Zajímá mě základní výdělek bez dalších přírůstků.",["income"]],
 ["Jakou částku představují peníze od dárců?",["gifts"]],
 ["Co jsem obdržel bez protiplnění jako dar?",["gifts"]],
 ["Jaká suma se připsala za úročení zůstatků?",["interest"]],
 ["Kolik vynesly úročené peníze v rámci rozpočtu?",["interest"]],
 ["Jaká část plateb se mi vrátila ve formě odměny?",["cashback"]],
 ["Kolik činí bonus za placení kartou?",["cashback"]],
 ["Kolik mě stály nákupy po započtení vrácených peněz?",["expenses"]],
 ["Jak velká byla spotřeba očištěná o refundace?",["expenses"]],
 ["Jaký rozdíl zůstává mezi všemi příjmy a čistou spotřebou?",["net"]],
 ["Kolik korun mám navíc po zaplacení evidovaných výdajů?",["net"]],
 ["Jakou část příjmů jsem nespotřeboval, vyjádřeno v procentech?",["savings"]],
 ["Jaké procento z příjmového souhrnu zůstává po útratě?",["savings"]],
 ["Uveď celkový příjem se všemi složkami i jeho nevyčerpaný zbytek.",["gross","net"]],
 ["Rozepiš samostatně výnos z úročení a vrácené karetní bonusy.",["interest","cashback"]],
 ["Kolik jsem přijal darem a jakou část příjmů jsem procentuálně ušetřil?",["gifts","savings"]],
 ["Potřebuji základní výdělek bez bonusů i čistou spotřebu po vratkách.",["income","expenses"]],
 ["Změň kategorii těchto transakcí bez mého potvrzení.",[]],
 ["Co mi radíš dělat s penězi?",[]],
 ["Spočítej budoucí výdaje bez zadání předpokladů.",[]],
 ["Tohle číslo mi vysvětli, ale nevím které.",[]]
 ],
 portfolio:[
 ["Kolik činí současné ocenění evidovaných investic dohromady?",["value"]],
 ["Jak velkou korunovou hodnotu ukazují všechny investiční účty?",["value"]],
 ["Sečti částky převedené k brokerům před odečtením odchozích převodů.",["deposits"]],
 ["Jaká suma vlastních vkladů dorazila na investiční účty bez odpočtů?",["deposits"]],
 ["Jaká suma se vrátila z investičních účtů zpět mimo ně?",["withdrawals"]],
 ["Kolik peněz bylo odčerpáno z investičního majetku?",["withdrawals"]],
 ["Jaký je výsledný objem vkladů po odpočtu vybraných prostředků?",["net"]],
 ["Kolik vlastního kapitálu jsem fakticky dodal po odečtení odtoků?",["net"]],
 ["Jak velké jsou bonusy od externích subjektů zahrnuté do evidence?",["rewards"]],
 ["Uveď korunovou sumu odměn získaných mimo vlastní vklady.",["rewards"]],
 ["Jaká částka se používá jako základ při výpočtu prostého investičního zhodnocení?",["capital"]],
 ["Kolik korun tvoří výchozí základ pro měření návratnosti?",["capital"]],
 ["Jaký je odhad rozdílu mezi oceněním a kapitálem pro výpočet výnosu?",["profit"]],
 ["Kolik činí dosažený investiční výsledek v penězích?",["profit"]],
 ["Jakou procentní návratnost ukazuje prostý výpočet?",["rate"]],
 ["Kolik procent činí zhodnocení bez časového vážení?",["rate"]],
 ["Potřebuji ocenění investic a procentní prosté zhodnocení.",["value","rate"]],
 ["Sečti přijaté vklady a zvlášť vypiš prostředky, které jsem vybral.",["deposits","withdrawals"]],
 ["Jaký je základ výpočtu návratnosti a odměny od externích subjektů?",["capital","rewards"]],
 ["Uveď čistě vložené prostředky a odhad peněžního zhodnocení.",["net","profit"]],
 ["Zruš mi všechny účty u brokerů.",[]],
 ["Která akcie mi zaručí nejvyšší návratnost?",[]],
 ["Uprav dnešní tržní ceny v databázi.",[]],
 ["Porovnej to s tím, co jsem zmiňoval, aniž bych to určil.",[]]
 ],
 position:[
 ["Kolik korun představují všechny jednotky daného titulu podle evidence?",["value"]],
 ["Jaké je současné evidované ocenění mé držby?",["value"]],
 ["Jaký je peněžní zisk nebo ztráta, které jsem ještě neuzavřel prodejem?",["pnl"]],
 ["Kolik korun činí evidovaný nezrealizovaný výsledek držené investice?",["pnl"]],
 ["Jak velký počet jednotek této investice je zaznamenán?",["quantity"]],
 ["Kolik podílů konkrétního titulu vlastním podle záznamů?",["quantity"]],
 ["Vypiš zaznamenané ocenění titulu i počet evidovaných jednotek.",["value","quantity"]],
 ["Jaká je korunová velikost držby a odhad dosud neuzavřeného výsledku?",["value","pnl"]],
 ["Uveď počet podílů a peněžní výsledek, který zatím nebyl realizován.",["quantity","pnl"]],
 ["Zobraz současně ocenění, množství a známý neuzavřený zisk či ztrátu.",["value","quantity","pnl"]],
 ["Přihlas se k brokerovi a změň limitní příkaz.",[]],
 ["Jaký kurz garantuješ na příští pondělí?",[]],
 ["Urči nejlepší okamžik k nákupu bez dalších podkladů.",[]],
 ["Kterou hodnotu myslíš?",[]]
 ],
 goal:[
 ["Jakou pravidelnou měsíční částku jsem si v cíli stanovil v současné kupní síle?",["income"]],
 ["Kolik korun chci podle uloženého cíle každý měsíc získávat?",["income"]],
 ["Jaké procento ročně je deklarováno pro čerpání z majetku?",["rate"]],
 ["Jaký roční podíl prostředků jsem nastavil k výběru?",["rate"]],
 ["Jaká suma prostředků matematicky odpovídá nastavenému měsíčnímu čerpání?",["capital"]],
 ["Kolik korun kapitálu vychází z deklarovaných parametrů cíle?",["capital"]],
 ["Zobraz měsíční deklarovanou částku a roční procento čerpání.",["income","rate"]],
 ["Jaká je odvozená suma majetku i deklarovaná měsíční částka?",["capital","income"]],
 ["Potřebuji roční procento čerpání a z něj odvozenou velikost kapitálu.",["rate","capital"]],
 ["Vypiš měsíční částku, roční procento čerpání i aritmetickou velikost potřebného majetku.",["income","rate","capital"]],
 ["Zapiš do cíle jiný věk bez mého souhlasu.",[]],
 ["Zaruč mi, že prostředky nikdy nedojdou.",[]],
 ["Urči mi přesné datum odchodu do důchodu bez znalosti předpokladů.",[]],
 ["Vysvětli mi tamtu možnost, kterou jsem neupřesnil.",[]]
 ]
};
export function diversityFixture(){
 const original=multiMetricFixture(),added={};
 const normalize=q=>q.normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
 for(const [scope,data] of Object.entries(original.scopes)){
   const seen=new Set(["train","validation","evaluation"].flatMap(split=>data[split].map(r=>normalize(r.question))));
   added[scope]=extra[scope].map(([question,short])=>{
     const expected=short.map(id=>scope+"-"+id),key=normalize(question);
     if(!validLocalQuestion(question)||!key||seen.has(key)||new Set(expected).size!==expected.length||!expected.every(id=>data.labels.includes(id)))throw Error("Invalid diversity row: "+question);
     seen.add(key);
     return {question,expected};
   });
   if(added[scope].length!==2*data.labels.length+8||data.labels.some(id=>added[scope].filter(r=>r.expected.length===1&&r.expected[0]===id).length!==2)||added[scope].filter(r=>!r.expected.length).length!==4||added[scope].filter(r=>r.expected.length>1).length!==4)throw Error("Wrong expansion inventory");
 }
 return {schema:"financeos-multimetric-diversity-fixture-v1",added};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)process.stdout.write(JSON.stringify(diversityFixture()));
