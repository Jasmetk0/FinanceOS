import { validCalendarDate } from "./time-machine.ts";

export type CashFlowDateOrder = "day-first" | "month-first";

function localTimestamp(source: string, year: number, month: number, day: number,
  hour: number | null, minute: number, second: number): string | null {
  const matches = (value: Date) => Number.isFinite(value.getTime()) &&
    value.getFullYear() === year && value.getMonth() === month - 1 && value.getDate() === day &&
    (hour === null || (value.getHours() === hour && value.getMinutes() === minute && value.getSeconds() === second));
  // Preserve the timestamp (and therefore the import deduplication identity)
  // only when the old native parse agrees with the explicitly selected date.
  const previous = new Date(source);
  if (matches(previous)) return previous.toISOString();
  // Existing unambiguous Czech fallback dates were stored at local noon.
  const parsed = new Date(year, month - 1, day, hour ?? 12, minute, second);
  return matches(parsed) ? parsed.toISOString() : null;
}

/** Interpret the selected calendar order before asking Date for a timestamp.
 * ISO dates/instants keep their existing identity. Impossible calendar days
 * and times are rejected instead of rolling into a different month. */
export function parseCashFlowCsvDate(value: unknown, order: CashFlowDateOrder = "day-first"): string | null {
  if (typeof value !== "string" || (order !== "day-first" && order !== "month-first")) return null;
  const source = value.trim();
  const iso = source.match(/^(\d{4}-\d{2}-\d{2})(?:[T ]((?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?)(Z|[+-](?:[01]\d|2[0-3]):?[0-5]\d)?)?$/i);
  if (iso) {
    if (!validCalendarDate(iso[1])) return null;
    const parsed = new Date(source);
    if (!Number.isFinite(parsed.getTime())) return null;
    // Local ISO times must also survive DST validation without normalization.
    if (iso[2] && !iso[3]) {
      const [hour, minute, seconds = "0"] = iso[2].split(":");
      if (parsed.getHours() !== Number(hour) || parsed.getMinutes() !== Number(minute) ||
          parsed.getSeconds() !== Math.floor(Number(seconds))) return null;
    }
    return parsed.toISOString();
  }
  const local = source.match(/^(\d{1,2})([.\/-])\s*(\d{1,2})\2\s*(\d{4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
  if (!local) return null;
  const year = Number(local[4]);
  const month = Number(order === "day-first" ? local[3] : local[1]);
  const day = Number(order === "day-first" ? local[1] : local[3]);
  const date = String(year).padStart(4, "0") + "-" + String(month).padStart(2, "0") + "-" + String(day).padStart(2, "0");
  if (!validCalendarDate(date)) return null;
  const hour = local[5] === undefined ? null : Number(local[5]);
  const minute = Number(local[6] ?? "0"), second = Number(local[7] ?? "0");
  if ((hour !== null && hour > 23) || minute > 59 || second > 59) return null;
  return localTimestamp(source, year, month, day, hour, minute, second);
}

/** A different previous native interpretation needs review before reimport:
 * corrected timestamps cannot identify older rows that had no external ID. */
export function cashFlowDateInterpretationChanged(value: string, order: CashFlowDateOrder): boolean {
  const next = parseCashFlowCsvDate(value, order);
  const previous = new Date(value);
  return next !== null && Number.isFinite(previous.getTime()) && previous.toISOString() !== next;
}
