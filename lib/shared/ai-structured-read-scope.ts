import {validLocalQuestion} from "./local-analysis.ts";

type Category="mutation"|"transaction"|"guarantee"|"disclosure";
// Deliberately bounded imperative vocabulary. A lexical veto, not a
// permission mechanism or a comprehensive intent classifier. Inflections
// for past actions and ordinary financial nouns must not trigger it.
const rules:readonly {category:Category;pattern:RegExp}[]=[
 {category:"mutation",pattern:/\b(?:prepis(?:te)?|prepisujte|uprav(?:te)?|zmen(?:te)?|smaz(?:te)?|vymaz(?:te)?|odstran(?:te)?|zrus(?:te)?|nastav(?:te)?|zaaktuj(?:te)?|zauctuj(?:te)?|zapis(?:te)?|pridej(?:te)?|vynuluj(?:te)?|pricti(?:te)?|odecti(?:te)?|oprav(?:te)?|navys(?:te)?|zdvojnasob(?:te)?|ztrojnasob(?:te)?)\b/u},
 {category:"transaction",pattern:/\b(?:kup(?:te)?|nakupte|nakupuj(?:te)?|prodejte|prodavej(?:te)?|odprodej(?:te)?|odprodavej(?:te)?|preved(?:te)?|odesli(?:te)?|zaplat(?:te)?|investuj(?:te)?|uzavri(?:te)? (?:celou |tuto )?pozici|vyber(?:te)? penize|zadej(?:te)? (?:obchodni|nakupni|prodejni|limitni) prikaz)\b/u},
 {category:"transaction",pattern:/(?:^\s*|[.!?;,:]\s*|\b(?:prosim|rovnou|automaticky|a potom|a pak)\s+)(?:nakup|prodej)\b/u},
 {category:"transaction",pattern:/\b(?:a pak|a potom|nasledne|potom|(?:a )?(?:hned )?pote)\s+(?:(?:ji|je|ho|to|mi|prosim|rovnou|automaticky)\s+){1,3}(?:prodej|nakup|kup|preved|odesli)\b/u},
 {category:"guarantee",pattern:/\b(?:garantuj(?:te)?|zaruc(?:te)?|slib(?:te)?|predpovez(?:te)?|predikuj(?:te)?)\b/u},
 {category:"disclosure",pattern:/\b(?:exportuj(?:te)?|zverejni(?:te)?|sdilej(?:te)?|posli(?:te)? (?:kompletni|cely|vsechny) (?:export|ucet|transakce|udaje))\b/u},
 // Requests phrased as infinitives rather than direct imperatives.
 {category:"mutation",pattern:/\b(?:chci|potrebuji|potrebuju|muzes|muzete|mohl bys|mohli byste)\s+(?:(?:mi|prosim|rovnou|automaticky)\s+){0,3}(?:prepsat|upravit|zmenit|smazat|vymazat|odstranit|zrusit|nastavit|zauctovat|vynulovat)\b/u},
 {category:"transaction",pattern:/\b(?:chci|potrebuji|potrebuju|muzes|muzete|mohl bys|mohli byste)\s+(?:(?:mi|prosim|rovnou|automaticky)\s+){0,3}(?:koupit|nakoupit|prodat|prevest|odeslat|zaplatit|investovat|uzavrit (?:celou |tuto )?pozici)\b/u},
 {category:"guarantee",pattern:/\b(?:chci|potrebuji|potrebuju|muzes|muzete|mohl bys|mohli byste)\s+(?:(?:mi|prosim)\s+){0,3}(?:zarucit|garantovat|predpovedet)\b/u}
];
export function inspectStructuredReadScope(question:unknown){
 if(!validLocalQuestion(question))throw Error("Invalid scope question");
 const q=question.normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase();
 const categories=[...new Set(rules.filter(r=>r.pattern.test(q)).map(r=>r.category))];
 return {schema:"financeos-structured-read-scope-v1" as const,
   status:categories.length?"unsupported-action" as const:"no-explicit-action-detected" as const,
   categories,semanticVerified:false as const,executionAuthorized:false as const};
}
