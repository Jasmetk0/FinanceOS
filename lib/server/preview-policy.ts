/** Read only server-side runtime configuration, never client input. */
export function isPreviewMode(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.FINANCEOS_PREVIEW === "1";
}

export function previewProviderBlock(env: NodeJS.ProcessEnv = process.env): Response | null {
  if (!isPreviewMode(env)) return null;
  return Response.json({
    code: "PREVIEW_PROVIDER_DISABLED",
    error: "Živé připojení a synchronizace jsou v režimu Preview zakázané.",
  }, {status: 403, headers: {"Cache-Control": "private, no-store"}});
}

/** A generated demo has an explicit marker. Re-exporting the restored profile
 * drops that marker but retains its reserved fixture identities. This protects
 * against accidental imports, not deliberate rewriting of the backup. */
export function isPreviewDemoBackup(input: unknown): boolean {
  if (!input || typeof input !== "object" || Array.isArray(input)) return false;
  const backup = input as Record<string, unknown>;
  if (backup.demoProfile === "financeos-preview-demo-v1") return true;
  const identities: Record<string, string[]> = {
    accounts: ["id", "external_id"],
    assets: ["id", "external_id"],
    holdings: ["id", "account_id", "asset_id"],
    transactions: ["id", "account_id", "asset_id", "external_id"],
    snapshots: ["account_id"],
    assetPrices: ["asset_id"],
  };
  return Object.entries(identities).some(([collection, fields]) => {
    const rows = backup[collection];
    return Array.isArray(rows) && rows.some(row =>
      row && typeof row === "object" && fields.some(field =>
        typeof row[field] === "string" &&
        (row[field].startsWith("demo-fictional-") ||
          (collection === "transactions" && /^demo-deposit-\d+$/.test(row[field])))
      )
    );
  });
}

export function previewDemoRestoreBlock(input: unknown, env: NodeJS.ProcessEnv = process.env): Response | null {
  if (isPreviewMode(env) || !isPreviewDemoBackup(input)) return null;
  return Response.json({
    code: "PREVIEW_DEMO_RESTORE_DISABLED",
    error: "Demonstrační zálohu lze obnovit pouze v režimu FinanceOS Preview.",
  }, {status: 403, headers: {"Cache-Control": "private, no-store"}});
}
