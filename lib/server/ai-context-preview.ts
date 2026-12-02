import { getDb } from "@/lib/server/db";
import { readAiContextPreview } from "@/lib/server/ai-context-preview-query";

export function getAiContextPreview() {
  return readAiContextPreview(getDb());
}
