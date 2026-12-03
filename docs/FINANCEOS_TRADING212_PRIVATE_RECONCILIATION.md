# Private Trading 212 statement comparison preparation

This optional local diagnostic helps the owner compare the stored FinanceOS deposit/withdrawal ledger with independent broker statements. It is not a statement importer or a proof of complete history.

1. Stop all writers and preserve the original data directory and key context privately. Select a verified standalone pre-upgrade checkpoint or recovery-rehearsal copy created by FinanceOS.
2. From the repository with Node 24, run:
   ```
   node scripts/inspect-trading212-statement.mjs "<checkpoint-folder>/financeos.sqlite"
   ```
   Keep the output private. It contains financial totals even though raw data, names and identifiers are not emitted. Do not upload it to GitHub or include it in CI.
3. For each account alias, year, native currency and movement kind compare the recorded external scope with independent broker statements for the same scope and time basis. Aliases are local to the inspected snapshot, assigned in account-ID order; do not assume they are stable across backups. Verify account identity locally before comparing.
4. Review all non-external scopes separately, unassigned dates/accounts, missing values and unexpected signed directions. Native amounts are not converted or netted across currencies; CZK amounts are separately stored conversions, not statement-currency proof. Known sums omit missing/nonfinite values. These are signed sums of stored floating-point amounts, not independently rounded statement values; reconcile any precision or time-zone differences explicitly. Invalid dates are not assigned a year.
5. Check the historical traversal markers, but do not assume complete coverage from them. Compare individual broker rows and identifiers privately for discrepancies, duplicates or missing events. A matching aggregate alone is not proof of complete history.

The report deliberately labels statement comparison as not performed. It has no provider network, credentials, data writes, automatic reconciliation, or production app changes. It verifies the standalone checkpoint using the existing inspector and checks its SHA-256 after reading. CI uses synthetic fixtures only. Actual broker statement reconciliation and private backup/restore remain owner release gates.
