import { previewProviderBlock } from "@/lib/server/preview-policy";
import { publicSyncError } from "@/lib/server/public-sync-error";
import { NextResponse } from "next/server";
import { localOnly } from "@/lib/server/local-only";
import { syncAll, syncProvider } from "@/lib/server/sync";
import { parseSyncRequest } from "@/lib/shared/sync-coordinator";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function POST(request: Request) {
  const blocked = localOnly(request);
  if (blocked) return blocked;
  const previewBlock = previewProviderBlock();
  if (previewBlock) return previewBlock;

  try {
    let provider;
    try {
      ({provider} = parseSyncRequest(await request.text()));
    } catch {
      return NextResponse.json({error: "Neplatný požadavek synchronizace nebo nepodporovaný provider."},
        {status: 400, headers: {"Cache-Control": "private, no-store"}});
    }

    const results = provider ? [await syncProvider(provider)] : await syncAll();
    const ok = results.every((result) => result.ok);

    return NextResponse.json({ ok, results }, { status: ok ? 200 : 207, headers: {"Cache-Control": "private, no-store"} });
  } catch (error) {
    const message = publicSyncError(error);
    return NextResponse.json({ error: message }, { status: 500, headers: {"Cache-Control": "private, no-store"} });
  }
}
