/**
 * Public diagnostics must not echo arbitrary exception messages, remote
 * response bodies, URLs, credentials, or account details. Only fixed,
 * explicitly allowed messages and bounded numeric HTTP statuses survive.
 */
const safeMessages = new Set([
  "Kraken returned an invalid balance; previous snapshot retained.",
  "Kraken returned an invalid market price; previous snapshot retained.",
  "Kraken returned an invalid valuation; previous snapshot retained.",
  "Kraken returned an invalid trade; previous snapshot retained.",
  "Kraken cannot value an asset without a supported market pair; previous snapshot retained.",
  "Invalid Kraken history page limit",
  "Kraken history page limit exceeded",
  "Invalid Kraken history page size",
  "Invalid Kraken history cursor",
  "Repeated Kraken history cursor",
  "Invalid Kraken history page",
  "Kraken history count changed during pagination; retry",
  "Invalid or repeated Kraken history entry",
  "Incomplete Kraken history page",
  "Kraken ledger contains an invalid amount, fee, timestamp or asset; audit not completed.",
  "Kraken trade has no valid timestamp.",
  "Invalid Solana signature page",
  "Kraken API key is missing required read-only permissions. Enable Query Funds, Query Closed Trades and Query Ledger.",
  "Kraken API key has permissions FinanceOS does not accept. Create a dedicated read-only key.",
  "Unsupported encrypted credential format.",
  "FinanceOS encrypted credentials could not be authenticated. Check the original master key.",
  "Trading 212 is not connected.",
  "Trading 212 API key and secret are required.",
  "Kraken is not connected.",
  "Kraken API key and private key are required.",
  "Phantom is not connected.",
  "Phantom Solana address has an invalid format.",
  "Solana RPC returned no result.",
  "Solana RPC returned an error.",
  "Kraken returned an API error.",
  "Trading 212 historical order has no valid date; cursor not advanced.",
  "Trading 212 historical distribution has no valid amount; cursor not advanced.",
  "Trading 212 historical dividend has no valid date; cursor not advanced.",
  "Trading 212 historical cash movement has no valid amount; cursor not advanced.",
  "Trading 212 historical cash movement has no valid date; cursor not advanced.",
  "FinanceOS master key is missing. Restore the original key before using existing connections.",
  "Conflicting FinanceOS master keys; manual recovery required.",
  "Windows DPAPI could not protect the FinanceOS master key. Check your Windows user and key recovery.",
  "Windows DPAPI could not unlock the FinanceOS master key. Check your Windows user and key recovery.",
]);
const httpMessage = /^(?:Trading 212 request failed \(HTTP [1-5]\d{2}\)\.|Kraken (?:public |Funding )?request failed with HTTP [1-5]\d{2}\.|Solana RPC failed with HTTP [1-5]\d{2}\.)$/;
export const genericSyncError = "Synchronizace selhala. Citlivé detaily chyby nejsou zobrazeny.";

export function publicSyncError(error: unknown): string {
  // Do not stringify arbitrary thrown values, inspect causes or expose stacks.
  const message = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  // Reject line breaks explicitly (JS $ can match before a trailing newline).
  if (typeof message !== "string" || /[\r\n]/.test(message)) return genericSyncError;
  return safeMessages.has(message) || httpMessage.test(message) ? message : genericSyncError;
}
