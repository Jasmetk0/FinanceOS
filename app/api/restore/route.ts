import { previewDemoRestoreBlock } from "@/lib/server/preview-policy";
import { NextResponse } from "next/server";
import { localOnly } from "@/lib/server/local-only";
import { restoreExport } from "@/lib/server/restore";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const blocked = localOnly(request);
  if (blocked) return blocked;

  try {
    const body = (await request.json()) as unknown;
    const demoBlock = previewDemoRestoreBlock(body);
    if (demoBlock) return demoBlock;
    const result = restoreExport(body);
    return NextResponse.json({ ok: true, result }, {headers: {"Cache-Control": "private, no-store"}});
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return NextResponse.json({ error: message }, { status: 400, headers: {"Cache-Control": "private, no-store"} });
  }
}
