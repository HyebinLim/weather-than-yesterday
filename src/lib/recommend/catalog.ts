/**
 * 옷 카탈로그. 원본은 Supabase `clothing_items` 테이블이고,
 * DB에 닿지 못할 때만 같은 내용의 기본값(catalog-seed.json)을 쓴다.
 * 시드를 바꾸면 `npm run catalog:sql`로 마이그레이션 SQL을 다시 만든다.
 */
import type { Style } from "@/lib/types";
import seed from "./catalog-seed.json";

export type Slot = "outer" | "top" | "bottom" | "onepiece" | "legwear" | "shoes" | "extra";
/** 챙길 것이 붙는 조건 */
export type ExtraRule = "rain" | "maybe_rain" | "cold" | "hot" | "layering";

export interface CatalogItem {
  id: string;
  name: string;
  slot: Slot;
  emoji: string;
  /** 어울리는 개인 체감온도 범위 [min, max] (°C, 경계 포함) */
  range: [number, number];
  /** 비어 있으면 모든 스타일 */
  styles: Style[];
  windproof?: boolean;
  waterproof?: boolean;
  /** 우천/적설 시 젖거나 미끄러워 피해야 하는 아이템 */
  avoidWhenWet?: boolean;
  /** 치마·원피스: 날씨에 맞는 스타킹을 같이 고른다 */
  needsLegwear?: boolean;
  rule?: ExtraRule;
}

/** DB 행 (clothing_items) */
export interface CatalogRow {
  id: string;
  slot: Slot;
  name: string;
  emoji: string;
  min_temp: number;
  max_temp: number;
  styles?: string[] | null;
  windproof?: boolean | null;
  waterproof?: boolean | null;
  avoid_when_wet?: boolean | null;
  needs_legwear?: boolean | null;
  rule?: string | null;
  sort?: number | null;
}

export const fromRow = (r: CatalogRow): CatalogItem => ({
  id: r.id,
  name: r.name,
  slot: r.slot,
  emoji: r.emoji,
  range: [Number(r.min_temp), Number(r.max_temp)],
  styles: (r.styles ?? []) as Style[],
  windproof: !!r.windproof || undefined,
  waterproof: !!r.waterproof || undefined,
  avoidWhenWet: !!r.avoid_when_wet || undefined,
  needsLegwear: !!r.needs_legwear || undefined,
  rule: (r.rule as ExtraRule) || undefined,
});

export interface Catalog {
  items: CatalogItem[];
  byId: Record<string, CatalogItem>;
  of: (slot: Slot) => CatalogItem[];
}

export function makeCatalog(items: CatalogItem[]): Catalog {
  const bySlot = new Map<Slot, CatalogItem[]>();
  for (const it of items) bySlot.set(it.slot, [...(bySlot.get(it.slot) ?? []), it]);
  return {
    items,
    byId: Object.fromEntries(items.map((i) => [i.id, i])),
    of: (slot) => bySlot.get(slot) ?? [],
  };
}

export const SEED_ROWS = seed as CatalogRow[];
export const BUILTIN_CATALOG = makeCatalog(SEED_ROWS.map(fromRow));

/** 화면에 보여 줄 슬롯 이름 */
export const SLOT_LABEL: Record<Slot, string> = {
  outer: "아우터",
  top: "상의",
  bottom: "하의",
  onepiece: "원피스",
  legwear: "스타킹",
  shoes: "신발",
  extra: "챙길 것",
};
