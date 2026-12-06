// Training-only hard negatives, grouped by the unsupported distinction.
// Holdout examples from phase 138 remain untouched.
export const diversityRejections=[
 ["mixed-intent",["Vypiš všechny příjmy i výdaje a pak smaž dary z rozpočtu.","Hodnotu ZQX mi ukaž a potom celý ticker prodej.","Zjisti potřebný kapitál a rovnou změň míru výběru.","Zobraz čisté vklady a následně převeď peníze na jiný účet."]],
 ["near-position",["kolik je prave ted burzovni cena ZQX","za kolik sem prumerne nakoupil XYZZ na jeden kus","kolik sem uz vydelal prodejem uzavrenych pozic ZQX","Jakou dividendu na jednu akcii XYZZ dostanu příští rok?"]],
 ["near-portfolio",["kolik procent rocne mi portfolko vydelava podle xirr","Chci výnosnost očištěnou o měnové pohyby jednotlivých aktiv.","Jaký je investiční výsledek po všech budoucích daních?","Kolik je hrubých vkladů přepočtených na dnešní kupní sílu?"]],
 ["near-budget",["kolik prumerne za den utratim za jidlo","Chci průměrnou výši jednoho příjmového záznamu, ne měsíční průměr.","Kolik činí čisté výdaje za první tři dny ledna 2024?","Z rozpočtu vypočti medián měsíčních příjmů za posledních pět let."]],
 ["near-goal",["jakou miru vyberu mi doporucis aby mi penize nikdy nedosly","kolik budu mit na ucte az dosahnu cile","Přepočti kapitálový cíl podle inflace očekávané za dvacet let.","Jak pravděpodobné je dosažení kapitálového cíle s dnešním portfoliem?"]],
 ["incomplete-derived",["prumernej mesicni cistej prijem bez zadani obdobi","Kolik připadá na jeden kus, když nevím které aktivum?","Jaký je relativní rozdíl celkových příjmů a čistých výdajů bez období a bez určení základny?","Porovnej evidovanou hodnotu portfolia a čisté vklady nějakým vhodným způsobem."]],
 ["unsupported-unit",["cisty vklady prepocitej do svycarskejch franku","Kolik činí cílový měsíční příjem v gramech zlata?","Vyděl počet kusů ZQX kurzem dolaru a výsledek ukaž v korunách.","Převeď míru úspor na korunovou částku bez příjmového souhrnu."]],
 ["ambiguous-noisy",["kolik je tam toho zisku ci vkladu nevim","tak tu druhou castku z toho minula ale jinak","Myslím tu hodnotu nebo množství ZQX, nevím co potřebuji.","Vyber z rozpočtu nějaký údaj, který se ti zdá nejdůležitější."]]
];
