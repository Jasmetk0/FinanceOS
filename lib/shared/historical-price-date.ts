import {validCalendarDate} from "./time-machine.ts";

/** Daily price dates are calendar days, not locale-dependent timestamps.
 * Explicit ISO instants remain compatible with the original UTC-day API.
 * No Date.parse fallback for ambiguous or impossible calendar dates. */
export function parseHistoricalPriceDate(value:unknown):string|null {
  if(typeof value!=="string")return null;
  const input=value.trim();
  if(validCalendarDate(input))return input;
  const instant=input.match(/^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/);
  if(!instant||!validCalendarDate(instant[1]))return null;
  const parsed=new Date(input);
  if(!Number.isFinite(parsed.getTime()))return null;
  const day=parsed.toISOString().slice(0,10);
  return validCalendarDate(day)?day:null;
}

/** CSV also accepts explicit Czech dotted day-month-year notation.
 * Slash and hyphen day/month forms are intentionally not guessed. */
export function parseHistoricalPriceCsvDate(value:unknown):string|null {
  if(typeof value!=="string")return null;
  const dotted=value.trim().match(/^(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})$/);
  if(!dotted)return parseHistoricalPriceDate(value);
  return parseHistoricalPriceDate(dotted[3]+"-"+dotted[2].padStart(2,"0")+"-"+dotted[1].padStart(2,"0"));
}
