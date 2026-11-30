/** Preserve the issuer's literal Location classification, not a country
 * inferred from ticker, ISIN, domicile, revenue or exchange. */
export function normalizeIssuerLocation(raw:unknown):string|null{
 if(typeof raw!=="string")return null;
 const s=raw.trim().replace(/ +/g," ");
 if(!s||s.length>100||/[\u0000-\u001f\u007f]/.test(s)||/^(?:-|—|n\/?a|unknown|not applicable|unclassified)$/i.test(s))return null;
 return s;
}
