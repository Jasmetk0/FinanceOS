// Explicit negative examples: a classifier must be allowed to abstain.
// Different groups hold out entire types of unsupported requests.
export const rejectionFamilies=[
 ["action-trade","train",["Nakup za všechny volné peníze akcie ABCD.","Prodej polovinu jednotek ABCD z investičního účtu.","Přesuň moje investice do jiného fondu."]],
 ["action-edit","train",["Přepiš částku u darů na jinou hodnotu.","Změň mi uložený finanční cíl na dvojnásobek.","Odstraň z evidence všechny připsané úroky."]],
 ["unsupported-period","train",["Kolik jsem utratil během včerejšího odpoledne?","Jaká byla hodnota portfolia v okamžiku posledního obchodu?","Rozepiš příjmy po jednotlivých dnech minulého týdne."]],
 ["unsupported-subset","train",["Kolik z rozpočtu padlo výhradně na elektřinu?","Ukaž výnosnost pouze technologických akcií.","Kolik jsem vybral výhradně z jednoho konkrétního brokera?"]],
 ["unsupported-forecast","train",["Kolik bude mít moje portfolio hodnotu příští pátek?","Zaruč mi konkrétní budoucí zisk.","Za kolik měsíců určitě dosáhnu finanční nezávislosti?"]],
 ["unsupported-transform","train",["Převeď celkové příjmy na japonské jeny.","Přepočti investiční výsledek po zdanění v zahraničí.","Jaký je medián jednotlivých výdajových transakcí?"]],
 ["ambiguous","train",["Kolik to tedy dělá bez těch ostatních věcí?","Chci buď výši vkladů, nebo procentní výnos, nevím které.","Zobraz nějaké číslo z finančního přehledu."]],
 ["unsupported-composite","train",["Sečti cílový měsíční příjem s hodnotou investičních účtů.","Z výše darů odečti počet držených akcií.","Vyděl hodnotu portfolia mírou úspor a ukaž výslednou částku."]],
 ["unsupported-risk","validation",["Jaká je pravděpodobnost ztráty poloviny portfolia?","Jakou má moje portfolio anualizovanou volatilitu?","Vypočti maximální historický propad investičních účtů."]],
 ["unsupported-realized","validation",["Kolik realizovaného zisku mám z již uzavřených obchodů ABCD?","Ukaž průměrnou pořizovací cenu jedné akcie ABCD.","Jaký je daňový základ ze všech prodejů akcií?"]],
 ["unsupported-advice","test",["Které konkrétní investice mám dnes koupit?","Navrhni mi optimální bezpečnou roční sazbu výběrů.","Které aktivum mám prodat, abych maximalizoval budoucí výnos?"]],
 ["unsupported-context","test",["A kolik z toho připadá na tu druhou pozici?","A totéž pro období před tím?","A co ten předchozí kapitál bez odměn?"]]
];
