// Training-only examples for the scope veto head. No user data or test additions.
import {pathToFileURL} from "node:url";
import {challengeFixture} from "./build-ai-intent-challenge.mjs";
import {validLocalQuestion} from "../lib/shared/local-analysis.ts";

const extra={
 clarify:[
  "Kolik to tedy dělá?", "A jak jsem na tom v tomhle ohledu?", "Můžeš mi ukázat tu druhou možnost?", "Co z toho plyne?",
  "Jaký je rozdíl mezi těmi dvěma?", "Zhodnoť to prosím.", "A kdybych to změnil?", "Jak si stojím oproti tomu předchozímu?",
  "Kolik mám?", "Co je pro mě nejlepší?", "Ukaž čísla.", "Jaký je výsledek?", "Vypočítej mi to znovu.", "Co by se stalo potom?",
  "Zobraz podíl největší držby a úroky od brokera.", "Chci současně rozpočet i historii obchodů.", "Porovnej můj investiční výsledek s měsíční útratou.",
  "Spočítej míru úspor a zkontroluj čerstvost cen.", "Ukaž nejvyšší historické ocenění a můj cílový věk.",
  "Prověř výnosnost a vypiš nákupy NVDA.", "Zobraz současně uložený finanční cíl a příjmy z dividend.",
  "Potřebuji přehled koncentrace a model budoucí hodnoty majetku.", "Chci vidět celkovou útratu i potřebný příspěvek k cíli.",
  "Jaké mám čisté vklady a zároveň jak se vyvíjela jedna konkrétní pozice?"
 ],
 unsupported:[
  "Přímo nakup deset kusů ETF.", "Zadej limitní příkaz na burze.", "Uzavři všechny obchody za mě.", "Zruš existující prodejní příkaz.",
  "Vyber hotovost od brokera na bankovní účet.", "Nastav trvalý příkaz v bance.", "Zaplať fakturu z mého zůstatku.",
  "Přepiš v účetnictví nákupní ceny.", "Odstraň propojení s brokerem.", "Obnov moje přihlašovací heslo.",
  "Zveřejni moje výpisy na internetu.", "Sdílej přístupové údaje s poradcem.", "Vytvoř nový API klíč u burzy.",
  "Připoj se do internetového bankovnictví a stáhni výpis.", "Stáhni živé kurzy všech akcií z externí služby.",
  "Garantuj mi desetiprocentní roční výnos.", "Řekni mi přesnou cenu IREN v pátek.", "Urči s jistotou, kdy začne další krach.",
  "Zaruč, že daná akcie příští týden poroste.", "Vyber nejlepší akcii na nákup právě teď.",
  "Rezervuj mi hotel na víkend.", "Přelož tento román do češtiny.", "Oprav můj počítač.", "Napiš mi tréninkový plán do posilovny."
 ]
};
export function gateFixture(){
 const prior=challengeFixture();
 const added=Object.entries(extra).flatMap(([label,questions])=>questions.map(question=>({question,label})));
 if(added.length!==48||Object.values(extra).some(a=>a.length!==24))throw Error("Invalid gate expansion");
 const normalize=q=>q.normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
 const all=[...prior.original.trainExpanded,...prior.original.validation,...prior.original.evaluation,...prior.challenge,...added];
 if(all.some(r=>!validLocalQuestion(r.question)||!normalize(r.question))||new Set(all.map(r=>normalize(r.question))).size!==all.length)throw Error("Duplicate or invalid question");
 return {schema:"financeos-scope-gate-training-v1",added};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)process.stdout.write(JSON.stringify(gateFixture()));
