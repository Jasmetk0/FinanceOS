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

## Optional automated aggregate comparison

Prepare an independent, manually normalized UTF-8 comma-separated CSV from your broker statement. Do not copy the FinanceOS totals into it. This is deliberately **not** an automatic parser for the broker's export format. Use the same calendar year and verified account alias, native currency, movement kind, exact row count and signed amount (deposit positive, withdrawal negative; preserve corrections as signed). The header is `account,year,currency,kind,count,signedTotal`; for example:

```csv
account,year,currency,kind,count,signedTotal
account-1,2026,CZK,deposit,12,12000
account-1,2026,CZK,withdrawal,2,-500
```

Run `node scripts/inspect-trading212-statement.mjs "<checkpoint-folder>/financeos.sqlite" "<private-normalized-statement.csv>"`. The 2 MiB input limit, strict columns, decimal syntax (up to eight fractional digits), unique group keys and account aliases are validated. Compare only explicitly supplied account/year pairs. Within each pair, the union of stored external groups and supplied statement groups is reported: differences in amount/count, absent stored groups, omitted statement groups and missing native amounts stay distinct. Supply explicit zero rows for known empty groups when useful; omission is not proof of zero. No implicit rounding tolerance is applied; small floating-point differences require review. Internal/unclassified scope and invalid dates/accounts/currencies stay in the separate preparation evidence. Even exact aggregate equality is not row-level reconciliation, and the output always states `completeHistoryProven: false`. All financial output remains private. No production data was tested.

The command returns exit code 0 when a report is generated, even when differences are present; review `comparison.statusCounts`, all groups and review flags. Exit code 1 means the input could not be validated or read. The optional CSV must be a regular file, not a symlink, directory or special file. The reader rejects invalid UTF-8, oversized input and detected changes while reading. This is a local input safety check, not a filesystem sandbox or a guarantee against concurrent adversarial modification. Keep both inputs stationary during inspection.
