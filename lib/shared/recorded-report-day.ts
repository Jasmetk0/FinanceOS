import {validCalendarDate} from "./time-machine.ts";

/** Preserve the explicitly stored calendar day, as the existing annual
 * reports do; never shift transactions across years using a guessed zone.
 * Date-only and valid ISO-style local/zoned timestamps are accepted. */
export function recordedReportDay(value:unknown):string|null {
 if(typeof value!=="string")return null;
 const match=value.match(/^(\d{4}-\d{2}-\d{2})(?:[T ](?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,9})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)?)?$/);
 if(!match||match[0]!==value||Number(match[1].slice(0,4))<1900||!validCalendarDate(match[1]))return null;
 return match[1];
}
