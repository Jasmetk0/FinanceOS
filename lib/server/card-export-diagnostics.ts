/** Local diagnostics for rich CSV exports. Never retain remote error bodies or signed URLs. */
export const CARD_EXPORT_ERROR_KEY = "card_export_last_error";
export const CARD_EXPORT_GENERIC_ERROR = "Trading 212 card export failed.";
export class CardExportHttpError extends Error {
  readonly status: number;
  constructor(operation: "request" | "download", status: number) {
    super(`Trading 212 card export ${operation} failed (HTTP ${status}).`);
    this.status = status;
  }
}
export function cardExportRetryDelay(error: unknown): number {
  return error instanceof CardExportHttpError && error.status === 429
    ? 24 * 60 * 60 * 1000 : 60 * 60 * 1000;
}
export function shouldShrinkCardExportWindow(error: unknown, days: number): boolean {
  return days > 1 && error instanceof CardExportHttpError &&
    (error.status === 400 || error.status === 413);
}
const known = new Set([
  "Trading 212 CSV export has missing required cash-flow columns.",
  "Trading 212 CSV export has invalid row structure.",
  "Trading 212 CSV export has an invalid recognized cash movement.",
  "Trading 212 CSV export has conflicting cash identities.",
  "Trading 212 CSV download must use HTTPS.",
  "Invalid Trading 212 export backfill cursor.",
  "Pending Trading 212 card export report is no longer listed.",
  "Trading 212 card export ended with status Failed.",
  "Trading 212 card export ended with status Canceled.",
  "Finished Trading 212 card export did not provide a download link.",
  ...[90, 30, 7, 1].map(days => "Trading 212 odmítl dlouhý export; další sync zkusí " + days + " dní."),
  CARD_EXPORT_GENERIC_ERROR,
]);
export function publicCardExportError(value: unknown): string {
  const message = value instanceof Error ? value.message : typeof value === "string" ? value : "";
  if (typeof message !== "string" || /[\r\n]/.test(message)) return CARD_EXPORT_GENERIC_ERROR;
  return known.has(message) || /^Trading 212 card export (?:request|download) failed \(HTTP [1-5]\d{2}\)\.$/.test(message)
    ? message : CARD_EXPORT_GENERIC_ERROR;
}
export function redactCardExportState<T extends {provider?: unknown; key?: unknown; value?: unknown}>(row: T): T {
  return row.provider === "trading212" && row.key === CARD_EXPORT_ERROR_KEY && row.value != null
    ? {...row, value: publicCardExportError(row.value)} : row;
}
