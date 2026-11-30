/** One process-wide queue; all callers share queued and running provider work. */
export function createSyncCoordinator<P extends string, R>(
  run: (provider: P) => Promise<R>,
  onError: (provider: P, error: unknown) => R,
) {
  const pending = new Map<P, Promise<R>>();
  let tail: Promise<unknown> = Promise.resolve();
  let batch: { jobs: Map<P, Promise<R>>; result: Promise<R[]> } | undefined;

  function one(provider: P): Promise<R> {
    const existing = batch?.jobs.get(provider) ?? pending.get(provider);
    if (existing) return existing;
    const job = tail.then(() => run(provider)).catch(error => onError(provider, error));
    const tracked = job.finally(() => {
      if (pending.get(provider) === tracked) pending.delete(provider);
    });
    pending.set(provider, tracked);
    // A provider failure must not poison the queue for the next provider.
    tail = tracked.then(() => undefined, () => undefined);
    return tracked;
  }

  function all(providers: readonly P[]): Promise<R[]> {
    if (batch) return batch.result;
    // Register the WHOLE batch before running the first provider. Otherwise a
    // manual request for a later provider could race the sequential loop.
    const jobs = new Map([...new Set(providers)].map(provider => [provider, one(provider)] as const));
    const result = Promise.allSettled(jobs.values()).then(settled =>
      settled.map((entry, index) => {
        if (entry.status === "fulfilled") return entry.value;
        throw new Error("Sync result reporting failed for " + [...jobs.keys()][index], {cause: entry.reason});
      }),
    ).finally(() => {
      if (batch?.result === result) batch = undefined;
    });
    batch = { jobs, result };
    return result;
  }

  return { one, all };
}

export const SYNC_PROVIDERS = ["trading212", "kraken", "phantom"] as const;
export type SyncProvider = typeof SYNC_PROVIDERS[number];

export function isSyncProvider(value: unknown): value is SyncProvider {
  return typeof value === "string" && SYNC_PROVIDERS.some(provider => provider === value);
}

/** Empty body or empty object means all; unknown/malformed input never triggers a sync. */
export function parseSyncRequest(text: string): { provider: SyncProvider | null } {
  const body: unknown = text.trim() ? JSON.parse(text) : {};
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new TypeError("Požadavek synchronizace musí být JSON objekt.");
  }
  const value = (body as Record<string, unknown>).provider;
  if (value === undefined) return {provider: null};
  if (!isSyncProvider(value)) throw new TypeError("Nepodporovaný poskytovatel automatické synchronizace.");
  return {provider: value};
}
