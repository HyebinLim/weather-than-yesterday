import type { OuterId, Style } from "@/lib/types";

export type Slot = "outer" | "top" | "bottom" | "shoes" | "extra";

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
  /** 우천/적설 시 미끄럼·젖음에 약해 피해야 하는 아이템 */
  avoidWhenWet?: boolean;
}

const ALL: Style[] = [];

export const OUTER_LABELS: Record<OuterId, string> = {
  cardigan: "가디건",
  jacket_trench: "자켓/트렌치",
  fleece: "플리스",
  light_padding: "경량패딩",
  wool_coat: "울코트",
  short_padding: "숏패딩",
  long_padding: "롱패딩",
};

export const OUTERS: CatalogItem[] = [
  { id: "cardigan", name: "가디건", slot: "outer", emoji: "🧶", range: [15, 22], styles: ALL },
  { id: "jacket_trench", name: "자켓/트렌치", slot: "outer", emoji: "🧥", range: [10, 19], styles: ALL, windproof: true },
  { id: "fleece", name: "플리스", slot: "outer", emoji: "🐑", range: [6, 16], styles: ALL },
  { id: "light_padding", name: "경량패딩", slot: "outer", emoji: "🪶", range: [3, 13], styles: ALL, windproof: true },
  { id: "wool_coat", name: "울코트", slot: "outer", emoji: "🧥", range: [0, 11], styles: ALL },
  { id: "short_padding", name: "숏패딩", slot: "outer", emoji: "🧊", range: [-12, 5], styles: ALL, windproof: true },
  { id: "long_padding", name: "롱패딩", slot: "outer", emoji: "🛡️", range: [-30, 2], styles: ALL, windproof: true },
];

export const TOPS: CatalogItem[] = [
  { id: "top_tee", name: "반팔 티셔츠", slot: "top", emoji: "👕", range: [23, 45], styles: ["casual", "sporty"] },
  { id: "top_sports_tee", name: "기능성 반팔", slot: "top", emoji: "🎽", range: [20, 45], styles: ["sporty"] },
  { id: "top_short_shirt", name: "반팔 셔츠", slot: "top", emoji: "👔", range: [23, 45], styles: ["office"] },
  { id: "top_linen", name: "린넨 셔츠", slot: "top", emoji: "👔", range: [26, 45], styles: ["office", "casual"] },
  { id: "top_longsleeve", name: "긴팔 티셔츠", slot: "top", emoji: "👕", range: [17, 23], styles: ["casual", "sporty"] },
  { id: "top_shirt", name: "긴팔 셔츠·블라우스", slot: "top", emoji: "👔", range: [12, 23], styles: ["office", "casual"] },
  { id: "top_knit_thin", name: "얇은 니트", slot: "top", emoji: "🧶", range: [12, 19], styles: ["office", "casual"] },
  { id: "top_sweatshirt", name: "맨투맨", slot: "top", emoji: "👕", range: [10, 19], styles: ["casual"] },
  { id: "top_hoodie", name: "후드티", slot: "top", emoji: "🧥", range: [8, 19], styles: ["sporty", "casual"] },
  { id: "top_knit", name: "도톰한 니트", slot: "top", emoji: "🧶", range: [-30, 11], styles: ["office", "casual"] },
  { id: "top_turtleneck", name: "터틀넥 니트", slot: "top", emoji: "🧣", range: [-30, 8], styles: ["office", "casual"] },
  { id: "top_brushed", name: "기모 맨투맨·후드", slot: "top", emoji: "🧸", range: [-30, 9], styles: ["casual", "sporty"] },
];

export const BOTTOMS: CatalogItem[] = [
  { id: "bottom_shorts", name: "반바지", slot: "bottom", emoji: "🩳", range: [26, 45], styles: ["casual", "sporty"] },
  { id: "bottom_linen", name: "린넨 팬츠", slot: "bottom", emoji: "👖", range: [24, 45], styles: ["office", "casual"] },
  { id: "bottom_cotton", name: "면바지", slot: "bottom", emoji: "👖", range: [15, 27], styles: ["casual", "office"] },
  { id: "bottom_slacks", name: "슬랙스", slot: "bottom", emoji: "👖", range: [5, 27], styles: ["office"] },
  { id: "bottom_jeans", name: "청바지", slot: "bottom", emoji: "👖", range: [5, 22], styles: ["casual"] },
  { id: "bottom_jogger", name: "조거 팬츠", slot: "bottom", emoji: "🏃", range: [8, 25], styles: ["sporty"] },
  { id: "bottom_wool_slacks", name: "울·기모 슬랙스", slot: "bottom", emoji: "👖", range: [-30, 8], styles: ["office"] },
  { id: "bottom_brushed", name: "기모 바지", slot: "bottom", emoji: "👖", range: [-30, 8], styles: ["casual", "sporty"] },
];

export const SHOES: CatalogItem[] = [
  { id: "shoes_sandal", name: "샌들", slot: "shoes", emoji: "🩴", range: [25, 45], styles: ["casual", "sporty"], avoidWhenWet: true },
  { id: "shoes_sneakers", name: "스니커즈", slot: "shoes", emoji: "👟", range: [-5, 30], styles: ["casual"], avoidWhenWet: true },
  { id: "shoes_running", name: "러닝화", slot: "shoes", emoji: "👟", range: [-5, 35], styles: ["sporty"], avoidWhenWet: true },
  { id: "shoes_loafer", name: "로퍼·구두", slot: "shoes", emoji: "👞", range: [0, 35], styles: ["office"], avoidWhenWet: true },
  { id: "shoes_boots", name: "워커·첼시 부츠", slot: "shoes", emoji: "🥾", range: [-15, 8], styles: ["casual", "office"] },
  { id: "shoes_winter_boots", name: "방한화·어그", slot: "shoes", emoji: "🥾", range: [-30, -3], styles: ["casual", "sporty"] },
  { id: "shoes_waterproof", name: "방수 스니커즈(고어텍스)", slot: "shoes", emoji: "💧", range: [-30, 30], styles: ["casual", "sporty", "office"], waterproof: true },
  { id: "shoes_rain_boots", name: "레인부츠", slot: "shoes", emoji: "🌧️", range: [-5, 45], styles: ["casual", "office"], waterproof: true },
  { id: "shoes_waterproof_boots", name: "방수 부츠(미끄럼 방지)", slot: "shoes", emoji: "❄️", range: [-30, 10], styles: ["casual", "office", "sporty"], waterproof: true },
];

/** 소품(챙길 것). 조건은 엔진에서 판단, 여기선 메타데이터만. */
export const EXTRAS: Record<string, CatalogItem> = {
  umbrella: { id: "extra_umbrella", name: "우산", slot: "extra", emoji: "☂️", range: [-50, 50], styles: ALL },
  folding_umbrella: { id: "extra_folding_umbrella", name: "접이식 우산", slot: "extra", emoji: "🌂", range: [-50, 50], styles: ALL },
  scarf: { id: "extra_scarf", name: "목도리", slot: "extra", emoji: "🧣", range: [-50, 5], styles: ALL },
  gloves: { id: "extra_gloves", name: "장갑", slot: "extra", emoji: "🧤", range: [-50, 0], styles: ALL },
  beanie: { id: "extra_beanie", name: "비니·귀마개", slot: "extra", emoji: "🧢", range: [-50, -5], styles: ALL },
  heat_inner: { id: "extra_heat_inner", name: "발열 내의", slot: "extra", emoji: "🔥", range: [-50, 4], styles: ALL },
  hot_pack: { id: "extra_hot_pack", name: "핫팩", slot: "extra", emoji: "♨️", range: [-50, -5], styles: ALL },
  sunscreen: { id: "extra_sunscreen", name: "선크림·모자", slot: "extra", emoji: "🧴", range: [27, 50], styles: ALL },
  light_layer: { id: "extra_light_layer", name: "벗기 쉬운 얇은 이너", slot: "extra", emoji: "🧅", range: [-50, 50], styles: ALL },
};

export const ITEM_INDEX: Record<string, CatalogItem> = Object.fromEntries(
  [...OUTERS, ...TOPS, ...BOTTOMS, ...SHOES, ...Object.values(EXTRAS)].map((i) => [i.id, i]),
);
