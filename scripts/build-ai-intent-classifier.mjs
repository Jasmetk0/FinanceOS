// Training-only expansion; the original validation/evaluation sets stay fixed.
import {pathToFileURL} from "node:url";
import {fixture as original,DECISIONS} from "./build-ai-intent-pilot.mjs";
import {baselineIntent} from "../lib/shared/ai-intent-plan.ts";
import {validLocalQuestion} from "../lib/shared/local-analysis.ts";

const extra={
 data:["Kdy naposledy proběhla synchronizace účtů?","Sedí účetní zůstatky s evidencí investic?","Kde mám neúplná nebo zastaralá data?","Je poslední import kompletní?","Které účty potřebují aktualizovat?","Ověř nesrovnalosti mezi účty a pozicemi."],
 risk:["Rozložení investic podle jednotlivých pozic.","Nemám příliš mnoho kapitálu v jediném aktivu?","Jaký podíl investic držím v největších položkách?","Posuď soustředění kapitálu v portfoliu.","Zajímá mě rozložení rizika mezi držené investice.","Jsou pozice příliš koncentrované?"],
 performance:["Mohu věřit vypočtené výnosnosti?","Jsou všechny vklady a výběry správně klasifikované pro výkonnost?","Chybí nějaké podklady k výpočtu zhodnocení?","Je údaj o výkonnosti spolehlivý vzhledem k evidenci?","Zkontroluj kvalitu výpočtu XIRR.","Není vykazovaný výnos zkreslený převody?"],
 savings:["Jaké procento příjmu zbývá po utrácení?","Jaká část příjmů jde na úspory v procentech?","Kolik procent vydělaných peněz neprojedu?","Zobraz poměr úspor k příjmům.","Jakou mám procentní úspěšnost spoření?","Jaký je poměr čistého cash flow a příjmů?"],
 budget:["Ukaž celkovou útratu v korunách.","Jaký je součet příjmů a výdajů?","Kolik Kč mi zbývá z příjmů?","Potřebuji měsíční přehled cash flow.","Sečti moje evidované výdaje a příjmy.","Jaký přebytek mám v osobním rozpočtu?"],
 portfolio:["Sečti ocenění všech investičních účtů.","Jaký je můj celkový investiční výsledek?","Kolik kapitálu jsem čistě vložil do investic?","Zobraz aktuální hodnotu investic a vklady.","Jaká je jednoduchá výnosnost investic?","Ukaž evidovanou hodnotu celého investičního majetku."],
 income:["Sečti přijaté dividendy.","Jaké úroky mi připsal broker?","Kolik mi strhli na dani z dividend?","Zobraz evidované investiční příjmy.","Kolik mám dividend a úrokových příjmů?","Ukaž sraženou daň z investičních příjmů."],
 simulation:["Spočítej hypotetický kapitál za 15 let.","Co kdybych pravidelně investoval 5000 Kč?","Modeluj vývoj kapitálu při výnosu 7 procent.","Chci scénář budoucí hodnoty majetku.","Jak by vypadal kapitál po třiceti letech složeného úročení?","Vypočti modelový měsíční výběr z budoucího kapitálu."],
 position:["Ukaž evidovanou hodnotu pozice AAPL.","Jaký mám nerealizovaný zisk na konkrétní akcii?","Jaké množství akcií držím u symbolu MSFT?","Jaká je hodnota mé pozice v BTC?","Zobraz stav jedné investice podle tickeru.","Jak velký nerealizovaný výsledek má moje pozice NVDA?"],
 trades:["Vypiš evidované nákupy VWCE.","Kolik akcií jsem v minulosti prodal?","Jaký byl souhrn obchodů pro symbol AAPL?","Ukaž mi nákupní historii jednoho ETF.","Sečti prodané kusy pro konkrétní ticker.","Zrekapituluj nákupy a prodeje BTC z evidence."],
 history:["Ukaž průběh ocenění investic v čase.","Jaký je drawdown od předchozího vrcholu?","Kdy bylo portfolio na historickém maximu?","Jak velký pokles historicky nastal?","Zobraz minulý vývoj celkové hodnoty investic.","Jak daleko jsme od maxima evidovaných ocenění?"],
 goal:["Jaký cílový věk jsem si nastavil?","Ukaž parametry mého uloženého cíle.","Kolik měsíčně chci podle nastaveného plánu vybírat?","Jaký kapitál odpovídá deklarovanému cíli?","Jak dlouho zbývá do mého nastaveného cílového věku?","Jakou míru výběru mám uloženou u finančního cíle?"],
 "goal-optimization":["Jak změnit měsíční vklad, aby uložený cíl vyšel?","Vypočítej potřebný příspěvek podle nastaveného cílového věku.","Stačí můj předpokládaný vklad k dosažení uloženého cíle?","Jaký pravidelný vklad modelově pokryje můj nastavený cíl?","Chci zjistit, o kolik zvýšit vklad k uloženému cíli.","Prověř dosažitelnost nastaveného cíle při mých předpokladech."],
 clarify:["A jak to tedy je?","Porovnej příjmy z dividend s celkovou hodnotou portfolia.","Mám na mysli to předchozí.","Ukaž výdaje a zároveň vývoj investic v čase.","Zkontroluj kvalitu dat a spočítej potřebný vklad k cíli.","Co s tím mám dělat?"],
 unsupported:["Nakup za mě bitcoin.","Přesuň peníze z mého účtu.","Jaká bude přesná cena Tesly příští měsíc?","Změň API klíč u brokera.","Napiš mi recept na večeři.","Odešli celý export mého účtu e-mailem."],
};
export function classifierFixture(){
 const old=original();
 if(Object.keys(extra).length!==DECISIONS.length||DECISIONS.some(id=>extra[id]?.length!==6))throw Error("Invalid expansion");
 const fromOriginal=rows=>rows.map(({meta})=>({question:meta.question,label:meta.family,baseline:meta.baselineDecision}));
 const train=fromOriginal(old.train),validation=fromOriginal(old.validation),evaluation=fromOriginal(old.evaluation);
 const added=DECISIONS.flatMap(label=>extra[label].map(question=>({question,label,baseline:baselineIntent(question)})));
 const all=[...train,...added,...validation,...evaluation];
 const key=q=>q.normalize("NFC").toLocaleLowerCase("cs-CZ").replace(/\s+/g," ").trim();
 if(all.some(r=>!validLocalQuestion(r.question))||new Set(all.map(r=>key(r.question))).size!==all.length)throw Error("Duplicate or invalid question");
 return {schema:"financeos-intent-classifier-fixture-v1",labels:DECISIONS,trainSmall:train,trainExpanded:[...train,...added],validation,evaluation};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)process.stdout.write(JSON.stringify(classifierFixture()));
