import type { SupabaseClient } from "@supabase/supabase-js";
import { BUILTIN_CATALOG, fromRow, makeCatalog, type Catalog, type CatalogRow } from "./catalog";

const TTL_MS = 10 * 60 * 1000;
let cached: { at: number; catalog: Catalog } | null = null;

/** DB(clothing_items)에서 카탈로그를 읽는다. 10분 캐시, 실패하거나 비어 있으면 기본 카탈로그 */
export async function loadCatalog(supabase: SupabaseClient): Promise<Catalog> {
  if (cached && Date.now() - cached.at < TTL_MS) return cached.catalog;
  const { data, error } = await supabase
    .from("clothing_items")
    .select("id, slot, name, emoji, min_temp, max_temp, styles, windproof, waterproof, avoid_when_wet, needs_legwear, rule, sort")
    .eq("active", true)
    .order("sort");
  if (error || !data?.length) return BUILTIN_CATALOG; // 0006 실행 전이거나 일시 오류 — 캐시하지 않고 다음에 다시 시도
  const catalog = makeCatalog((data as CatalogRow[]).map(fromRow));
  cached = { at: Date.now(), catalog };
  return catalog;
}
