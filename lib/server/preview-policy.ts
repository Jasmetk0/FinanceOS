/** Read only server-side runtime configuration, never client input. */
export function isPreviewMode(env: Pick<NodeJS.ProcessEnv, "FINANCEOS_PREVIEW"> = process.env): boolean {
  return env.FINANCEOS_PREVIEW === "1";
}

export function previewProviderBlock(env: Pick<NodeJS.ProcessEnv, "FINANCEOS_PREVIEW"> = process.env): Response | null {
  if (!isPreviewMode(env)) return null;
  return Response.json({
    code: "PREVIEW_PROVIDER_DISABLED",
    error: "Živé připojení a synchronizace jsou v režimu Preview zakázané.",
  }, {status: 403, headers: {"Cache-Control": "private, no-store"}});
}
