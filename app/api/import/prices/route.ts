import { NextResponse } from "next/server";
import { localOnly } from "@/lib/server/local-only";
import {
  importHistoricalPrices,
  reviewHistoricalPrices,
  type HistoricalPriceRow,
} from "@/lib/server/historical-prices";

import { StalePriceImportReview } from "@/lib/server/historical-price-review";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function POST(request: Request) {
  const blocked = localOnly(request);
  if (blocked) return blocked;

  try {
    const body = (await request.json()) as {
      assetId?: unknown;
      defaultCurrency?: unknown;
      source?: unknown;
      rows?: unknown;
      action?: unknown;
      reviewFingerprint?: unknown;
      overwrite?: unknown;
      repairMissingFx?: unknown;
    };

    const rows = Array.isArray(body.rows)
      ? (body.rows as HistoricalPriceRow[])
      : [];

    const input = {
      assetId: String(body.assetId || ""),
      defaultCurrency: String(body.defaultCurrency || ""),
      source: String(body.source || "CSV import"),
      rows,
    };
    if(body.action==="review")return NextResponse.json({ok:true,review:reviewHistoricalPrices(input)},{headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
    const result=await importHistoricalPrices({...input,reviewFingerprint:body.reviewFingerprint,overwrite:body.overwrite===true,repairMissingFx:body.repairMissingFx===true});
    return NextResponse.json({ ok: true, result },{headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return NextResponse.json({ error: message }, { status: error instanceof StalePriceImportReview ? 409 : 400,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"} });
  }
}
