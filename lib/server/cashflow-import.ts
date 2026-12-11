import { getDb } from "@/lib/server/db";
import { ensureManualAccount, upsertTransaction } from "@/lib/server/repository";
import { maybeToCzk } from "@/lib/server/fx";
import {
  importCashFlowRows,
  type CashFlowImportInput,
} from "./cashflow-import-core.ts";

export {
  CashFlowLegacySourceRequiredError,
  type CashFlowImportRow,
} from "./cashflow-import-core.ts";

export function importCashFlow(input: CashFlowImportInput) {
  return importCashFlowRows(input, {
    db: getDb(),
    ensureAccount: ensureManualAccount,
    writeTransaction: upsertTransaction,
    toCzk: maybeToCzk,
  });
}
