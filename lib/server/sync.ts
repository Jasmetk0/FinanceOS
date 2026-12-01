import { publicSyncError } from "@/lib/server/public-sync-error";
import type { ProviderId } from "@/lib/domain";
import { createSyncCoordinator, isSyncProvider, type SyncProvider } from "@/lib/shared/sync-coordinator";
import {
  listConnections,
  markConnectionError,
  markConnectionSynced,
  markConnectionSyncing,
} from "@/lib/server/repository";
import { syncTrading212 } from "@/lib/server/integrations/trading212";
import { syncKraken } from "@/lib/server/integrations/kraken";
import { syncPhantom } from "@/lib/server/integrations/phantom";

export interface SyncResult {
  provider: ProviderId;
  ok: boolean;
  detail?: unknown;
  error?: string;
}

const globalSync = globalThis as typeof globalThis & {
  __financeOsSyncCoordinator?: ReturnType<typeof createSyncCoordinator<SyncProvider, SyncResult>>;
};

function syncCoordinator() {
  return globalSync.__financeOsSyncCoordinator ??= createSyncCoordinator<SyncProvider, SyncResult>(
    performSync,
    (provider, error) => ({provider, ok: false, error: publicSyncError(error)}),
  );
}

async function performSync(provider: SyncProvider): Promise<SyncResult> {
  try {
    markConnectionSyncing(provider);
    let detail: unknown;

    switch (provider) {
      case "trading212":
        detail = await syncTrading212();
        break;
      case "kraken":
        detail = await syncKraken();
        break;
      case "phantom":
        detail = await syncPhantom();
        break;
      default:
        throw new Error(
          `Provider ${provider} does not support automatic sync yet.`,
        );
    }

    markConnectionSynced(provider);
    return { provider, ok: true, detail };
  } catch (error) {
    const message = publicSyncError(error);
    try {
      markConnectionError(provider, message);
    } catch {
      return { provider, ok: false, error: message + " (stav synchronizace se nepodařilo uložit)" };
    }
    return { provider, ok: false, error: message };
  }
}

export function syncProvider(provider: SyncProvider): Promise<SyncResult> {
  return syncCoordinator().one(provider);
}

export function syncAll(): Promise<SyncResult[]> {
  const providers = listConnections().map(connection => connection.provider).filter(isSyncProvider);
  return syncCoordinator().all(providers);
}
