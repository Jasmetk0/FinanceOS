import { NextResponse } from "next/server";
import { localOnly } from "@/lib/server/local-only";
import {
  importCashFlow,
  CashFlowLegacySourceRequiredError,
  type CashFlowImportRow,
} from "@/lib/server/cashflow-import";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function POST(request: Request) {
  const blocked = localOnly(request);
  if (blocked) return blocked;

  try {
    const body = (await request.json()) as {
      importSource?: unknown;
      legacyMatchAction?: unknown;
      defaultCurrency?: unknown;
      positiveKind?: unknown;
      negativeKind?: unknown;
      rows?: unknown;
    };

    const rows = Array.isArray(body.rows)
      ? (body.rows as CashFlowImportRow[])
      : [];

    const result = await importCashFlow({
      importSource: typeof body.importSource === "string" ? body.importSource : "",
      legacyMatchAction: body.legacyMatchAction,
      defaultCurrency: String(body.defaultCurrency || "CZK"),
      positiveKind: String(body.positiveKind || "income"),
      negativeKind: String(body.negativeKind || "expense"),
      rows,
    });

    return NextResponse.json({ ok: true, result });
  } catch (error) {
    if (error instanceof CashFlowLegacySourceRequiredError) {
      return NextResponse.json(
        { error: error.message, code: error.code, legacyMatches: error.legacyMatches },
        { status: 409 },
      );
    }
    const message = error instanceof Error ? error.message : String(error);
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
