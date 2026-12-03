# Standalone checkpoint integrity

The private local inspector now checks SQLite physical integrity and declared foreign keys independently. A passing physical integrity check does not imply referential consistency.

From the repository with Node 24, on a private standalone checkpoint:
```
node scripts/inspect-checkpoint.mjs "<path-to-pre-upgrade-folder>/financeos.sqlite"
node scripts/recovery-rehearsal.mjs "<path-to-pre-upgrade-folder>/financeos.sqlite"
```

A successful inspection includes `foreignKeys: "ok"`. This means SQLite found no violation of declared foreign keys in the inspected copy. It does not prove that every business-level relationship is declared or correct, that the broker history is complete, or that credentials can be restored. An inconsistent checkpoint is retained; the inspection/rehearsal fails rather than repairing or deleting the original. Checkpoint creation is deliberately unchanged so even an inconsistent source can be preserved for recovery.

No private identifiers or individual violating rows are emitted by the CLI. Keep the report and checkpoint private; do not upload financial records or keys. Rehearsal creates a separate copy only, not a live restoration or a cross-version downgrade test. Stop all writers and separately preserve the original data directory and key context before a real upgrade. Actual interactive Windows acceptance and private backup/restore remain release gates.
