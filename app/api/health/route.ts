import { isPreviewMode } from "@/lib/server/preview-policy";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET() {
  return NextResponse.json({
    ok: true,
    app: "FinanceOS",
    version: 1,
    preview: isPreviewMode(),
  });
}
