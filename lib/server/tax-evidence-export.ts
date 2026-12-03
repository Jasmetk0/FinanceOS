import type {DatabaseSync} from "node:sqlite";
import {validCalendarDate} from "../shared/time-machine.ts";
import {securitiesRuleReference} from "../shared/securities-rule-reference.ts";
import {readFifoEvidence} from "./fifo-evidence.ts";
import {readGrossSales} from "./gross-sale-evidence.ts";
import {readDistributionTaxEvidence} from "./distribution-tax-evidence.ts";
import {readCryptoEvidence} from "./crypto-tax-evidence.ts";
/** A consistent local snapshot of all modeled evidence, not a tax return.
 * No raw payloads, wallet addresses, connection records or credentials. */
export function buildTaxEvidenceExport(db:DatabaseSync,year:number,asOf:string){
 if(!Number.isInteger(year)||year<1900||!validCalendarDate(asOf)||Number(asOf.slice(0,4))!==year)throw new RangeError("Invalid evidence year");
 db.exec("SAVEPOINT financeos_tax_export");
 try{
   const securities=readFifoEvidence(db,year,asOf,true);
   const grossSales=readGrossSales(db,year,asOf,true);
   const distributions=readDistributionTaxEvidence(db,year,asOf,true);
   const crypto=readCryptoEvidence(db,year,asOf,true);
   // Detect accidental future regression to presentation caps.
   if(securities.sales.length!==securities.saleCount||grossSales.details.length!==grossSales.saleCount||
      distributions.details.length!==distributions.recordCount||crypto.sales.length!==crypto.saleCount||
      crypto.movementDetails.length!==crypto.transferCount+crypto.otherCount||
      [...securities.sales,...crypto.sales].some(s=>s.matches.length!==s.matchCount))throw Error("Truncated tax evidence");
   const result={schemaVersion:1,kind:"financeos-tax-evidence",year,asOf,exportedAt:new Date().toISOString(),
     scope:"Dated modeled records in supported ledger scope plus unassignable-date counts; not proof of complete taxpayer history.",
     limitations:[
       "Not a tax return, tax base or determination of exemption.",
       "FIFO is illustrative; opening balances, corporate actions and source completeness are unverified.",
       "Recorded CZK cash amounts may be net or reconstructed; gross trade candidates retain original currencies.",
       "Gross sale candidates are blocked when the same supported sell fill identity occurs more than once for the same provider and account anywhere in the stored ledger, including undated and out-of-period rows; this is a conservative evidence guard, not a tax determination.",
       "Dividend withholding entries are unlinked; source country and net dividend are unverified.",
       "Trading 212 distribution candidates with repeated references within the same provider/account across all stored relevant non-fee distribution rows are excluded from candidate gross/account sums; recorded CZK flows and separate withholding entries remain unchanged.",
       "Distributions, withholding and gross sale candidates with unassignable ledger dates are excluded from the selected year; separate counts are across all dates, not a tax-year allocation. FIFO and crypto retain undated movements as inventory blockers; undated sales and movements are not assigned to a year.",
       "Crypto swaps, cross-wallet basis, ownership and fee treatment are not resolved.",
       "Only matched purchase fragments are exported, not an inventory of every unsold purchase.",
       "No statutory FX calculation, taxpayer-wide value test or legal tax liability.",
       "Sensitive financial data; do not share without review."
     ],securitiesReference:securitiesRuleReference(year),securities,grossSales,distributions,crypto};
   db.exec("RELEASE financeos_tax_export");
   return result;
 }catch(error){
   db.exec("ROLLBACK TO financeos_tax_export");db.exec("RELEASE financeos_tax_export");throw error;
 }
}
