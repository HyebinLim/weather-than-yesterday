/**
 * 개인화 옷차림 추천 엔진 (순수 함수 — 서버/클라이언트/테스트 어디서나 동작)
 *
 * 1) 외출 시간대별 체감온도 + (추위 성향 보정 + 학습 보정 temp_offset) = 개인 체감온도
 * 2) 더 추운 시간대를 기준으로 슬롯마다 후보를 점수화 (카탈로그는 DB clothing_items)
 *    하의는 '상의 + 바지/치마' 와 '원피스' 중 점수가 좋은 쪽. 치마·원피스면 날씨에 맞는 스타킹을 같이 고른다
 * 3) 소거법: 보유하지 않은 아우터, '나 이거 없어'로 제외한 아이템은 후보에서 제거
 * 3-1) 입은 옷으로 학습: 자주 입는 옷은 조금 먼저, 옷마다 학습된 따뜻함 보정만큼 적정 온도를 옮긴다
 * 3-2) 바깥에 있는 시간: 오래 있을수록 더 춥게(더울 땐 더 덥게), 잠깐이면 덜 춥게 본다
 * 3-3) 다양하게: 점수가 거의 같은 옷들은 날짜마다 돌아가며 추천 (같은 날엔 같은 추천)
 * 3-4) 바꾸기 학습: '바꾸기'로 고른 옷은 그날 체감(pt)을 기억해, 비슷한 체감(±3°C)인 날 먼저
 * 3-5) 세부 피드백: 손발·목이 시린 편 → 장갑·목도리를 더 일찍, 기모 하의 ↑ / 실내가 더운 편 → 이너를 얇게
 * 4) 예외 규칙: 비/눈(또는 강수확률 30%↑) → 방수 신발, 강풍 → 아우터 한 단계 따뜻하게(방풍),
 *    기온차 8°C↑·대중교통 → 탈착 쉬운 겉옷 + 얇은/중간 이너
 */
import type { ColdSensitivity, Comfort, ItemStats, OuterId, OutdoorTime, Style } from "@/lib/types";
import { SENSITIVITY_OFFSET } from "@/lib/types";
import { isDusty, PM25_LABEL, type AirQuality } from "@/lib/weather/air";
import { round1 } from "@/lib/weather/feelsLike";
import { isRainy, isSnowy, WIND_STRONG, type WindowSummary } from "@/lib/weather/summary";
import { BUILTIN_CATALOG, type Catalog, type CatalogItem, type Slot } from "./catalog";

export interface EngineProfile {
  cold_sensitivity: ColdSensitivity;
  /** 예전 온보딩에서 고른 스타일(지금은 입은 옷으로 학습, 없으면 기본값) */
  styles?: Style[];
  /** 더는 추천에 쓰지 않음 (예전 데이터 호환용) */
  owned_outers?: OuterId[];
  temp_offset: number;
  excluded_items: string[];
  outdoor_time?: OutdoorTime;
  item_stats?: ItemStats;
  /** 원피스·치마도 추천받기 */
  skirt_ok?: boolean;
  /** 피드백 세부 태그로 배운 것 */
  comfort?: Comfort | null;
}

export interface EngineOptions {
  catalog?: Catalog;
  /** 날짜 등 — 비슷한 후보 중 무엇을 고를지 날마다 바꾸는 씨앗. 없으면 항상 같은 결과 */
  seed?: string;
  /** 오늘 사용자가 직접 바꾼 옷 (swap_item) — 그 칸은 이 옷으로 고정 */
  picks?: Partial<Record<SwapSlot, string>>;
  /** 초미세먼지 — '나쁨' 이상이면 챙길 것에 마스크 */
  air?: AirQuality | null;
  /** 오늘 직접 챙긴·추가한 것(add)과 오늘만 뺀 것(remove) — 스타킹·양말과 챙길 것 */
  todayItems?: Record<string, "add" | "remove">;
}

/** '오늘은 다른 걸로' 바꿀 수 있는 칸 */
export type SwapSlot = "outer" | "top" | "bottom" | "legwear" | "shoes";

export interface RecItem {
  id: string;
  name: string;
  emoji: string;
  slot: Slot;
  reason?: string;
  /** 오늘 직접 챙김/추가함 (✓) */
  checked?: boolean;
}

export interface OutfitRecommendation {
  /** 개인 보정이 반영된 기준 체감온도(더 추운 시간대) — 피드백 로그의 effective_temp */
  effectiveTemp: number;
  /** 추천 기준이 된 시간대의 실제 체감(개인 보정 전)과 그 시간대 "07:30-08:30" */
  baseFeels?: number;
  baseWindow?: string;
  /** 바깥에 있는 시간 보정 (°C) */
  outdoorAdj?: number;
  /** 추천 근거 한 줄: "저녁 -10°C 급락 기준으로 골랐어요" */
  basisLine?: string;
  warmTemp: number;
  personalOffset: number;
  layering: boolean;
  gap: number;
  flags: { rain: boolean; snow: boolean; windy: boolean };
  outer: RecItem | null;
  /** 오늘 직접 뺀 항목(줄) — 화면에서 '＋ 다시 넣기' */
  removedSlots?: ("outer" | "top" | "bottom" | "legwear" | "shoes")[];
  /** 상의 또는 원피스(slot: "onepiece" — 이때 bottom 은 null) */
  top: RecItem | null;
  bottom: RecItem | null;
  /** 치마·원피스일 때 스타킹 (맨다리면 null) */
  legwear?: RecItem | null;
  shoes: RecItem | null;
  /** 칸마다 '오늘은 이걸로' 대안 (점수 순, 최대 4개) */
  alternatives?: Partial<Record<SwapSlot, RecItem[]>>;
  extras: RecItem[];
  notes: string[];
}

export const LAYERING_GAP = 8;
const EXTREMITY_ITEMS = new Set(["extra_gloves", "extra_scarf", "extra_beanie"]);
const EXTRA_PRIORITY: Record<string, number> = {
  extra_umbrella: 0,
  extra_folding_umbrella: 1,
  extra_mask: 2,
  extra_light_layer: 2,
  extra_scarf: 3,
  extra_gloves: 3,
  extra_sunscreen: 3,
  extra_ac_layer: 4,
  extra_heat_inner: 4,
  extra_beanie: 6,
  extra_hot_pack: 7,
  extra_handfan: 7,
};
export const MASK_ID = "extra_mask";
export const NO_OUTER_ABOVE = 23;
/** 이 온도(개인 체감) 이상이면 치마·원피스에 스타킹 없이 */
export const BARE_LEGS_ABOVE = 24;

interface PickOptions {
  temp: number;
  styles: Style[];
  excluded: Set<string>;
  penalty?: (item: CatalogItem) => number;
  stats?: ItemStats;
  seed?: string;
}

/** 자주 입은 옷 가산점 (최대 1.5점 — 온도가 1°C 안팎으로 비슷할 때만 순서를 바꾸는 정도) */
export const familiarBonus = (n: number) => Math.min(n, 5) * 0.3;

/**
 * '오늘은 다른 걸로' 건너뛴 옷 벌점: 건너뛴 횟수에서 입은 횟수의 절반을 뺀 만큼 (최대 3점).
 * 워커처럼 가끔 귀찮은 옷은 조금만 밀리고, 실제로 입으면 다시 올라온다.
 */
export const skipPenalty = (st?: { n: number; skip?: number }) =>
  Math.min(3, Math.max(0, (st?.skip ?? 0) - (st?.n ?? 0) * 0.5) * 0.8);

/** '바꾸기'로 비슷한 체감(±4°C)에 고른 기록 */
const nearPicks = (pt: number[] | undefined, temp: number) => (pt ?? []).filter((t) => Math.abs(t - temp) <= 4);
/** 비슷한 체감에 고른 적이 있는 옷 가산점 (한 번에 0.8점, 최대 2.4점) */
export const swapTempBonus = (pt: number[] | undefined, temp: number) => Math.min(2.4, nearPicks(pt, temp).length * 0.8);

/** 날짜+옷 id 로 0 ~ 0.8 사이 고정 난수 — 비슷한 후보끼리 날마다 순서가 바뀐다 */
export function dayJitter(seed: string | undefined, id: string): number {
  if (!seed) return 0;
  let h = 2166136261;
  for (const c of seed + "|" + id) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  return (h % 1000) / 1250;
}

/** 날짜+이름 으로 0~99 고정 값 — 씨앗이 없으면 100 (테스트에선 늘 '아님') */
export function dayPercent(seed: string | undefined, name: string): number {
  if (!seed) return 100;
  let h = 2166136261;
  for (const c of seed + "#" + name) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  return h % 100;
}

/** 점수가 낮을수록 좋음. 범위 밖이면 거리만큼 벌점(너무 얇은 쪽은 더 큰 벌점). */
/** 처음(입은 옷 기록이 적을 때) 쓰는 기본 스타일: 출근·캐주얼. 운동복 위주 아이템은 학습되기 전엔 뒤로 */
export const DEFAULT_STYLES: Style[] = ["office", "casual"];
const STYLE_MIN_WEARS = 5; // 입은 옷 기록이 이만큼 쌓이면 스타일을 학습값으로
const STYLE_MIN_SHARE = 0.2; // 입은 옷 중 이 비율 이상 나온 스타일만

/**
 * 입은 옷 기록(item_stats)에서 스타일을 배운다. 기록이 적으면 null.
 * 예) 트레이닝 팬츠·운동화를 자주 입으면 'sporty'가 들어가 운동복 계열도 추천된다.
 */
export function learnedStyles(stats: ItemStats, catalog: Catalog): Style[] | null {
  const weight: Partial<Record<Style, number>> = {};
  let total = 0;
  for (const [id, st] of Object.entries(stats)) {
    const item = catalog.byId[id];
    if (!item || item.styles.length === 0 || st.n <= 0) continue;
    total += st.n;
    for (const s of item.styles) weight[s] = (weight[s] ?? 0) + st.n;
  }
  if (total < STYLE_MIN_WEARS) return null;
  const out = (Object.keys(weight) as Style[]).filter((s) => (weight[s] ?? 0) / total >= STYLE_MIN_SHARE);
  return out.length ? out : null;
}

export function scoreItem(item: CatalogItem, { temp, styles, penalty, stats, seed }: Omit<PickOptions, "excluded">): number {
  const st = stats?.[item.id];
  const shift = st?.shift ?? 0; // +면 '내 것은 더 얇다' → 더 따뜻한 날에 맞는 옷
  let [min, max] = [item.range[0] + shift, item.range[1] + shift];
  // 경계 온도 학습: 비슷한 체감에 2번 이상 직접 고른 옷은 그 온도까지 '맞는 옷'으로 본다
  const near = nearPicks(st?.pt, temp);
  if (near.length >= 2) [min, max] = [Math.min(min, Math.min(...near) - 1), Math.max(max, Math.max(...near) + 1)];
  let score: number;
  if (temp < min) score = (min - temp) * 3; // 옷이 너무 얇다 → 추움
  else if (temp > max) score = (temp - max) * 2; // 옷이 너무 두껍다 → 더움
  else score = Math.abs(temp - (min + max) / 2) * 0.1;

  if (styles.length > 0 && item.styles.length > 0 && !item.styles.some((s) => styles.includes(s))) score += 4;
  return (
    score +
    (penalty?.(item) ?? 0) -
    familiarBonus(st?.n ?? 0) -
    swapTempBonus(st?.pt, temp) +
    skipPenalty(st) +
    dayJitter(seed, item.id)
  );
}

/** 후보를 점수 순으로 (제외한 것 빼고) */
export function rankAll(items: CatalogItem[], opts: PickOptions): { item: CatalogItem; score: number }[] {
  return items
    .filter((it) => !opts.excluded.has(it.id))
    .map((item) => ({ item, score: scoreItem(item, opts) }))
    .sort((a, b) => a.score - b.score);
}

export function bestOf(items: CatalogItem[], opts: PickOptions): { item: CatalogItem; score: number } | null {
  let best: { item: CatalogItem; score: number } | null = null;
  for (const it of items) {
    if (opts.excluded.has(it.id)) continue; // 소거법
    const score = scoreItem(it, opts);
    if (!best || score < best.score) best = { item: it, score };
  }
  return best;
}

export const pickBest = (items: CatalogItem[], opts: PickOptions) => bestOf(items, opts)?.item ?? null;

const toRec = (it: CatalogItem, reason?: string, name = it.name): RecItem => ({
  id: it.id,
  name,
  emoji: it.emoji,
  slot: it.slot,
  reason,
});

/** 바깥에 있는 시간에 따른 노출 보정 (°C, 개인 체감에 더함) */
export function outdoorOffset(t: OutdoorTime | undefined, feels: number): number {
  if (feels < 20) return { "10m": 2, "30m": 0, "1h": -1, "3h": -2 }[t ?? "30m"];
  if (feels >= 25) return { "10m": 0, "30m": 0, "1h": 1, "3h": 2 }[t ?? "30m"];
  return 0;
}

export function recommendOutfit(
  windows: (WindowSummary | null)[],
  profile: EngineProfile,
  opts: EngineOptions = {},
): OutfitRecommendation | null {
  const ws = windows.filter((w): w is WindowSummary => !!w);
  if (ws.length === 0) return null;
  const catalog = opts.catalog ?? BUILTIN_CATALOG;
  const seed = opts.seed;

  const personalOffset = SENSITIVITY_OFFSET[profile.cold_sensitivity] + profile.temp_offset;
  const personal = ws.map((w) => {
    const base = w.feels + personalOffset;
    return base + outdoorOffset(profile.outdoor_time, base);
  });
  const cold = round1(Math.min(...personal));
  const coldIdx = personal.indexOf(Math.min(...personal));
  const baseFeels = round1(ws[coldIdx].feels);
  const outdoorAdj = round1(cold - baseFeels - personalOffset);
  const warm = round1(Math.max(...personal));
  const gap = round1(warm - cold);
  // 하루 체감 차가 크거나, 오전이 가장 추운 때보다 5°C 이상 포근하면 → 겉옷은 최저 기준, 이너는 낮 기준
  const amMild = personal[0] - cold >= 5;
  const layering = ws.length > 1 && (gap >= LAYERING_GAP || amMild);

  const rain = ws.some(isRainy);
  const snow = ws.some(isSnowy);
  const wet = rain || snow;
  const windy = ws.some((w) => w.wind >= WIND_STRONG);
  const maxPop = Math.max(...ws.map((w) => w.pop));
  // 신발은 강수확률 30%만 넘어도 젖을 걸 대비 (어그·스웨이드 대신 방수)
  const wetShoes = wet || maxPop >= 30;
  const extremities = Math.min(2, profile.comfort?.extremities ?? 0);
  const indoorHot = Math.min(2, profile.comfort?.indoor_hot ?? 0);
  // 탈착 쉬운 겉옷 + 얇은/중간 이너: 일교차가 크거나, 대중교통(실내 이동)이거나, 실내에서 더운 편
  const transit = (profile.outdoor_time ?? "30m") === "30m";
  const layerMode = cold < 20 && (layering || transit || indoorHot >= 1);

  const excluded = new Set(profile.excluded_items);
  const stats = profile.item_stats ?? {};
  // 스타일: 입은 옷에서 배운 값 → (예전에 고른 값) → 기본값
  const styles = learnedStyles(stats, catalog) ?? (profile.styles?.length ? profile.styles : DEFAULT_STYLES);
  const skirtOk = !!profile.skirt_ok;
  const base = { styles, excluded, stats, seed };
  const notes: string[] = [];
  const PICKED = "오늘 직접 고른 옷";
  /** 오늘 직접 고른 옷 (그 칸에 맞는 종류이고 빼지 않은 것만) */
  const picked = (slot: SwapSlot, kinds: Slot[]) => {
    const id = opts.picks?.[slot];
    const it = id ? catalog.byId[id] : undefined;
    return it && kinds.includes(it.slot) && !excluded.has(it.id) ? it : null;
  };
  const alternatives: Partial<Record<SwapSlot, RecItem[]>> = {};
  const altsOf = (ranked: { item: CatalogItem }[], chosen: string | undefined) =>
    ranked.filter((x) => x.item.id !== chosen).slice(0, 4).map((x) => toRec(x.item));

  // 오늘 직접 챙긴·뺀 것. "slot:outer"/"slot:legwear" remove = 오늘은 그 항목(줄) 자체를 뺀다
  const today = opts.todayItems ?? {};
  const removedToday = (id: string) => today[id] === "remove";
  const removedSlots = (["outer", "top", "bottom", "legwear", "shoes"] as const).filter((k) => removedToday(`slot:${k}`));

  // ── 아우터 ───────────────────────────────────────────────
  let outer: RecItem | null = null;
  const pickedOuter = picked("outer", ["outer"]);
  if ((cold < NO_OUTER_ABOVE || pickedOuter) && !removedSlots.includes("outer")) {
    // 보유 아우터 등록은 없앴다: 전체에서 고르고, 자주 입은 아우터(item_stats)가 우선, 없는 건 '나 이거 없어'로 뺀다
    // 강풍이면 같은 기온이라도 한 단계 따뜻하게(코트 → 패딩·방풍), 이너를 얇게 입는 날도 겉옷은 조금 더 따뜻하게
    const outerTemp = cold - (windy ? 3 : 0) - (layerMode && !layering ? 1 : 0);
    const ranked = rankAll(catalog.of("outer"), {
      ...base,
      temp: outerTemp,
      penalty: (o) => (windy && !o.windproof ? 5 : 0),
    });
    const best = pickedOuter ?? ranked[0]?.item ?? null;
    alternatives.outer = altsOf(ranked, best?.id);
    if (pickedOuter) {
      outer = toRec(pickedOuter, PICKED);
    } else if (best) {
      const reasons: string[] = [];
      if (windy && best.windproof) reasons.push("바람 강해 한 단계 따뜻하게");
      if (layering) reasons.push("낮엔 벗기 쉽게");
      const sh = stats[best.id]?.shift ?? 0;
      if (sh >= 1) reasons.push("내 것은 조금 얇은 편이라 감안했어요");
      else if (sh <= -1) reasons.push("내 것은 꽤 따뜻한 편이라 감안했어요");
      if (outerTemp < best.range[0] + sh) reasons.push("가장 따뜻한 쪽이에요 — 안에 한 겹 더");
      else if (outerTemp > best.range[1] + sh) reasons.push("가장 가벼운 쪽이에요");
      if (swapTempBonus(stats[best.id]?.pt, outerTemp) > 0) reasons.push("비슷한 날 직접 고른 옷");
      if (cold >= 20) reasons.push("아침저녁 걸치기용");
      outer = toRec(best, reasons.join(" · ") || undefined);
    } else {
      notes.push("추천할 수 있는 아우터가 없어요.");
    }
  }

  // ── 스타킹: 치마·원피스면 날씨에 맞는 것 (따뜻하면 맨다리) ──────────
  const bare = cold >= BARE_LEGS_ABOVE;
  const legChoice = bare ? null : bestOf(catalog.of("legwear"), { ...base, temp: cold });
  const legOk = bare || (!!legChoice && legChoice.score < 3);
  const wetPenalty = (i: CatalogItem) => (wet && i.avoidWhenWet ? 6 : 0);
  // 손발·목이 시린 편: 추운 날엔 기모 하의를 먼저
  const brushed = (i: CatalogItem) => (extremities > 0 && cold < 8 && i.name.includes("기모") ? -0.8 * extremities : 0);

  // ── 상의 + 하의  /  상의 + 치마  /  원피스 ──────────────────────
  // '원피스·치마도 입어요'를 켠 사람은 날짜마다 정해지는 '치마 데이'(약 45%, 아주 추운 날 25%)에 치마나 원피스
  // 레이어링·대중교통·실내가 더운 편: 이너는 실내 기준으로 얇게/중간 두께 (겉옷이 추위를 맡는다)
  const topTemp = layering
    ? warm + 2 // 이너는 가장 포근한 시간대(낮·실내) 기준
    : layerMode && cold < NO_OUTER_ABOVE
      ? cold + 3 + indoorHot * 1.5
      : cold;
  const thickTop = (i: CatalogItem) => (layerMode && (cold > -8 || layering) && i.range[1] <= 9 ? 2 : 0); // 두꺼운 단일 이너는 뒤로
  const topPick = bestOf(catalog.of("top"), { ...base, temp: topTemp, penalty: thickTop });
  const skirtPick = bestOf(
    catalog.of("bottom").filter((b) => b.needsLegwear),
    { ...base, temp: cold, penalty: wetPenalty },
  );
  const onePick = bestOf(catalog.of("onepiece"), { ...base, temp: cold, penalty: wetPenalty });
  const fits = (x: { score: number } | null) => !!x && x.score < 3;
  const skirtDay =
    skirtOk && legOk && (fits(skirtPick) || fits(onePick)) && dayPercent(seed, "skirt-day") < (cold < -5 ? 25 : 45);
  const wantDress = fits(onePick) && (!fits(skirtPick) || dayPercent(seed, "dress-or-skirt") < 50);

  let top: RecItem | null = null;
  let bottom: RecItem | null = null;
  let needsLeg = false;
  const topReason = layering
    ? "겉옷을 벗어도 괜찮은 두께"
    : layerMode && cold < NO_OUTER_ABOVE
      ? "실내에선 겉옷 벗고 이것만 입어도 괜찮은 두께"
      : undefined;
  const pickedTop = picked("top", ["top", "onepiece"]);
  const pickedBottom = picked("bottom", ["bottom"]);
  // 원피스 날인지: 오늘 고른 상의/하의가 있으면 그걸 따른다
  const dress = pickedTop ? pickedTop.slot === "onepiece" : pickedBottom ? false : skirtDay && wantDress;
  if (dress) {
    const d = pickedTop ?? onePick!.item;
    top = toRec(d, pickedTop ? PICKED : topReason);
    needsLeg = !!d.needsLegwear;
  } else {
    top = pickedTop ? toRec(pickedTop, PICKED) : topPick ? toRec(topPick.item, topReason) : null;
    const b =
      pickedBottom ??
      (skirtDay && skirtPick
        ? skirtPick.item
        : pickBest(
            catalog.of("bottom").filter((x) => !x.needsLegwear),
            { ...base, temp: cold, penalty: (x) => wetPenalty(x) + brushed(x) },
          ));
    if (b) {
      needsLeg = !!b.needsLegwear;
      bottom = pickedBottom
        ? toRec(b, PICKED)
        : wet && !b.needsLegwear
          ? toRec(b, "젖어도 티 덜 나는 어두운 색", `어두운 색 ${b.name}`)
          : toRec(b);
    }
  }
  const pickedLeg = picked("legwear", ["legwear"]);
  const legOff = removedSlots.includes("legwear");
  const addedLeg = Object.keys(today).find((id) => today[id] === "add" && catalog.byId[id]?.slot === "legwear");
  // 바지에도 자주 안에 신는 양말·스타킹(직접 추가해 입은 기록 2번↑)은 추운 날 먼저 권한다
  const habitLeg =
    !needsLeg && !legOff && cold < 10
      ? rankAll(
          catalog.of("legwear").filter((l) => (stats[l.id]?.n ?? 0) >= 2),
          { ...base, temp: cold },
        ).find((x) => x.score < 15)?.item // 바지 안이라 온도 맞춤은 느슨하게 (±5°C)
      : undefined;
  let legwear: RecItem | null = null;
  if (addedLeg) {
    legwear = { ...toRec(catalog.byId[addedLeg], needsLeg ? "직접 추가" : "직접 추가 · 바지 안에"), checked: true };
  } else {
    const legItem = needsLeg ? (pickedLeg ?? legChoice?.item ?? null) : (habitLeg ?? null);
    if (legItem && !legOff && !removedToday(legItem.id))
      legwear = toRec(
        legItem,
        pickedLeg && needsLeg ? PICKED : !needsLeg ? "자주 바지 안에 신어서" : cold < 0 ? "영하라 두툼하게" : undefined,
      );
  }

  // 대안: 상의(치마·원피스를 입는 사람은 원피스도), 하의(바지 + 치마), 스타킹
  alternatives.top = altsOf(
    rankAll(
      [...catalog.of("top"), ...(skirtOk ? catalog.of("onepiece") : [])],
      { ...base, temp: topTemp, penalty: (i) => (i.slot === "onepiece" ? wetPenalty(i) + (legOk ? 0 : 5) : thickTop(i)) },
    ),
    top?.id,
  );
  if (bottom) {
    alternatives.bottom = altsOf(
      rankAll(
        catalog.of("bottom").filter((b) => skirtOk || !b.needsLegwear),
        { ...base, temp: cold, penalty: (b) => wetPenalty(b) + brushed(b) + (b.needsLegwear && !legOk ? 5 : 0) },
      ),
      bottom.id,
    );
  }
  if (legwear) alternatives.legwear = altsOf(rankAll(catalog.of("legwear"), { ...base, temp: cold }), legwear.id);

  // ── 신발 (비/눈 → 방수 신발 우선) ──────────────────────────
  const shoesRanked = rankAll(catalog.of("shoes"), {
    ...base,
    temp: cold,
    penalty: (s) => {
      if (wetShoes) {
        if (!s.waterproof) return 20; // 방수 아닌 신발(어그·스웨이드 등)은 사실상 소거
        if (snow) return s.id === "shoes_waterproof_boots" ? 0 : 2;
        return 0;
      }
      return s.waterproof ? 3 : 0; // 맑은 날엔 일반 신발 우선
    },
  });
  const pickedShoes = picked("shoes", ["shoes"]);
  const shoesItem = pickedShoes ?? shoesRanked[0]?.item ?? null;
  let shoes = shoesItem
    ? toRec(
        shoesItem,
        pickedShoes
          ? PICKED
          : wetShoes && shoesItem.waterproof
            ? snow
              ? "눈길 미끄럼·젖음 방지"
              : wet
                ? "비에 젖지 않게"
                : `강수확률 ${maxPop}% — 젖어도 괜찮게`
            : undefined,
      )
    : null;
  alternatives.shoes = altsOf(shoesRanked, shoesItem?.id);

  // ── 챙길 것 (카탈로그의 rule 로 판단) ──────────────────────
  const extras: RecItem[] = [];
  const willRain = wet || maxPop >= 60;
  for (const it of catalog.of("extra")) {
    if (excluded.has(it.id) || removedToday(it.id)) continue;
    const [lo, hi] = it.range;
    switch (it.rule) {
      case "rain":
        if (willRain) extras.push(toRec(it, snow ? "눈 예보" : `강수확률 ${maxPop}%`));
        break;
      case "maybe_rain":
        if (!willRain && maxPop >= 30) extras.push(toRec(it, `강수확률 ${maxPop}%`));
        break;
      case "cold": {
        // 손발·목이 시린 편이면 장갑·목도리·비니를 더 따뜻한 날부터
        // + 자주 챙기는 건 2°C 일찍, 자주 '오늘만 빼기' 한 건 3°C 늦게
        const st = stats[it.id];
        const early =
          (extremities > 0 && EXTREMITY_ITEMS.has(it.id) ? 3 * extremities : 0) +
          ((st?.n ?? 0) >= 2 ? 2 : 0) -
          ((st?.skip ?? 0) >= 2 && (st?.skip ?? 0) > (st?.n ?? 0) ? 3 : 0);
        if (cold >= lo && cold <= hi + early && cold < 15)
          extras.push(
            toRec(
              it,
              it.id === "extra_scarf" && windy
                ? "바람이 목으로 들어와요"
                : early > 0 && cold > hi
                  ? extremities > 0 && EXTREMITY_ITEMS.has(it.id)
                    ? "손발·목이 시린 편이라 일찍"
                    : "자주 챙기셔서"
                  : undefined,
            ),
          );
        break;
      }
      case "hot":
        if (warm >= lo && warm <= hi) extras.push(toRec(it));
        break;
      case "layering":
        if (layering && !outer) extras.push(toRec(it, `기온 차 ${Math.round(gap)}°C`));
        break;
    }
  }

  // 초미세먼지 나쁨 이상 → 마스크 (카탈로그 밖 고정 아이템, ✕로 뺄 수 있음)
  const air = opts.air;
  if (isDusty(air) && !excluded.has(MASK_ID) && !removedToday(MASK_ID)) {
    extras.push({ id: MASK_ID, name: "마스크(KF80 이상)", emoji: "😷", slot: "extra", reason: `초미세먼지 ${PM25_LABEL[air!.grade]}` });
  }

  // 오늘 직접 챙긴 것: 제안에 있으면 ✓, 없으면 더한다
  for (const [id, st] of Object.entries(today)) {
    if (st !== "add") continue;
    const hit = extras.find((e) => e.id === id);
    if (hit) hit.checked = true;
    else if (catalog.byId[id]?.slot === "extra") extras.push({ ...toRec(catalog.byId[id], "직접 추가"), checked: true });
    else if (id === MASK_ID) extras.push({ id: MASK_ID, name: "마스크(KF80 이상)", emoji: "😷", slot: "extra", reason: "직접 추가", checked: true });
  }

  // 중요한 것부터 (화면엔 위의 2~3개만 먼저 보인다)
  const prio = (e: RecItem) =>
    (e.checked ? -10 : 0) + (EXTRA_PRIORITY[e.id] ?? 5) - (extremities > 0 && EXTREMITY_ITEMS.has(e.id) ? 2 : 0);
  extras.sort((a, b) => prio(a) - prio(b));

  // ── 안내 문구 ───────────────────────────────────────────
  if (snow) notes.push("눈 예보 — 방수·미끄럼 방지 신발과 어두운 하의를 우선했어요.");
  else if (rain) notes.push("비 예보 — 방수 신발과 어두운 하의를 우선했어요.");
  else if (wetShoes && shoesItem?.waterproof && !pickedShoes)
    notes.push(`강수확률 ${maxPop}% — 어그·스웨이드 대신 방수 신발로 골랐어요.`);
  if (windy) notes.push("바람이 강해요 — 같은 기온보다 한 단계 따뜻한 방풍 아우터로 골랐어요.");
  if (layering) notes.push(`하루 체감 차이 ${Math.round(gap)}°C — 겉옷은 가장 추울 때, 이너는 낮 기준으로 골랐어요.`);
  else if (layerMode && outer && cold < NO_OUTER_ABOVE)
    notes.push(
      indoorHot >= 1
        ? "실내에서 더운 편이라 겉옷은 따뜻하게, 이너는 얇게 골랐어요."
        : "대중교통·실내에선 겉옷을 벗기 쉽게, 이너는 중간 두께로 골랐어요.",
    );
  if (cold < 20 && (profile.outdoor_time === "1h" || profile.outdoor_time === "3h"))
    notes.push(`바깥에 ${profile.outdoor_time === "3h" ? "오래" : "꽤"} 계셔서 더 춥게 보고 골랐어요.`);
  if (cold < 20 && profile.outdoor_time === "10m") notes.push("밖에 잠깐만 계셔서 조금 가볍게 골랐어요.");

  // 근거 한 줄: 하루 중 가장 추운(더운 날은 가장 더운) 때의 실제 체감
  const hotDay = cold >= 22;
  const keyIdx = hotDay ? personal.indexOf(Math.max(...personal)) : coldIdx;
  const keyFeels = Math.round(ws[keyIdx].feels);
  const when = partOfDay(ws[keyIdx].hours[0] ?? 8);
  const dropped = !hotDay && keyIdx > 0 && ws[0].feels - ws[keyIdx].feels >= 5;
  const basisLine = hotDay
    ? `${when} ${keyFeels}°C 더위 기준으로 골랐어요`
    : `${when} ${keyFeels}°C${dropped ? " 급락" : ""} 기준으로 골랐어요`;

  // 어떤 항목이든 오늘만 직접 넣고(add) 뺄(slot:… remove) 수 있다
  const slotOf = (id: string) => {
    const sl = catalog.byId[id]?.slot;
    return sl === "onepiece" ? "top" : sl;
  };
  const addedFor = (k: string) => {
    const id = Object.keys(today).find((x) => today[x] === "add" && slotOf(x) === k);
    return id ? { ...toRec(catalog.byId[id], "직접 추가"), checked: true } : null;
  };
  const applyToday = (k: (typeof removedSlots)[number], cur: RecItem | null) =>
    addedFor(k) ?? (removedSlots.includes(k) ? null : cur);
  outer = applyToday("outer", outer);
  top = applyToday("top", top);
  bottom = top?.slot === "onepiece" && !addedFor("bottom") ? null : applyToday("bottom", bottom);
  shoes = applyToday("shoes", shoes);

  return {
    effectiveTemp: cold,
    basisLine,
    baseFeels,
    baseWindow: ws[coldIdx].window,
    outdoorAdj,
    warmTemp: warm,
    personalOffset,
    layering,
    gap,
    flags: { rain, snow, windy },
    outer,
    removedSlots,
    top,
    bottom,
    legwear,
    shoes,
    alternatives,
    extras,
    notes,
  };
}

/** 시각(시) → 오전 / 낮 / 저녁 / 밤 */
export function partOfDay(h: number): string {
  if (h < 12) return "오전";
  if (h < 17) return "낮";
  if (h < 20) return "저녁";
  return "밤";
}

/** 피드백 카드/로그용 한 줄 요약: "울코트 · 니트 원피스 · 검정 기모 스타킹 · 롱부츠" */
export function outfitOneLiner(r: Pick<OutfitRecommendation, "outer" | "top" | "bottom" | "shoes" | "legwear">): string {
  return [r.outer, r.top, r.bottom, r.legwear, r.shoes]
    .filter((x): x is RecItem => !!x)
    .map((x) => x.name)
    .join(" · ");
}
