/**
 * 개인화 옷차림 추천 엔진 (순수 함수 — 서버/클라이언트/테스트 어디서나 동작)
 *
 * 1) 외출 시간대별 체감온도 + (추위 성향 보정 + 학습 보정 temp_offset) = 개인 체감온도
 * 2) 더 추운 시간대를 기준으로 슬롯(아우터/상의/하의/신발)마다 후보를 점수화
 * 3) 소거법: 보유하지 않은 아우터, '나 이거 없어'로 제외한 아이템은 후보에서 제거
 * 3-1) 입은 옷으로 학습: 자주 입는 옷은 조금 먼저, 옷마다 학습된 따뜻함 보정만큼 적정 온도를 옮긴다
 * 3-2) 바깥에 있는 시간: 오래 있을수록 더 춥게(더울 땐 더 덥게), 잠깐이면 덜 춥게 본다
 * 4) 예외 규칙: 비/눈 → 방수 신발·어두운 하의, 강풍 → 방풍 아우터, 기온차 8°C↑ → 레이어링
 */
import type { ColdSensitivity, ItemStats, OuterId, OutdoorTime, Style } from "@/lib/types";
import { SENSITIVITY_OFFSET } from "@/lib/types";
import { round1 } from "@/lib/weather/feelsLike";
import { isRainy, isSnowy, WIND_STRONG, type WindowSummary } from "@/lib/weather/summary";
import { BOTTOMS, EXTRAS, OUTERS, SHOES, TOPS, type CatalogItem, type Slot } from "./catalog";

export interface EngineProfile {
  cold_sensitivity: ColdSensitivity;
  styles: Style[];
  owned_outers: OuterId[];
  temp_offset: number;
  excluded_items: string[];
  outdoor_time?: OutdoorTime;
  item_stats?: ItemStats;
}

export interface RecItem {
  id: string;
  name: string;
  emoji: string;
  slot: Slot;
  reason?: string;
}

export interface OutfitRecommendation {
  /** 개인 보정이 반영된 기준 체감온도(더 추운 시간대) — 피드백 로그의 effective_temp */
  effectiveTemp: number;
  warmTemp: number;
  personalOffset: number;
  layering: boolean;
  gap: number;
  flags: { rain: boolean; snow: boolean; windy: boolean };
  outer: RecItem | null;
  top: RecItem | null;
  bottom: RecItem | null;
  shoes: RecItem | null;
  extras: RecItem[];
  notes: string[];
}

export const LAYERING_GAP = 8;
export const NO_OUTER_ABOVE = 23;

interface PickOptions {
  temp: number;
  styles: Style[];
  excluded: Set<string>;
  penalty?: (item: CatalogItem) => number;
  stats?: ItemStats;
}

/** 자주 입은 옷 가산점 (최대 1.5점 — 온도가 1°C 안팎으로 비슷할 때만 순서를 바꾸는 정도) */
export const familiarBonus = (n: number) => Math.min(n, 5) * 0.3;

/** 점수가 낮을수록 좋음. 범위 밖이면 거리만큼 벌점(너무 얇은 쪽은 더 큰 벌점). */
export function scoreItem(item: CatalogItem, { temp, styles, penalty, stats }: Omit<PickOptions, "excluded">): number {
  const st = stats?.[item.id];
  const shift = st?.shift ?? 0; // +면 '내 것은 더 얇다' → 더 따뜻한 날에 맞는 옷
  const [min, max] = [item.range[0] + shift, item.range[1] + shift];
  let score: number;
  if (temp < min) score = (min - temp) * 3; // 옷이 너무 얇다 → 추움
  else if (temp > max) score = (temp - max) * 2; // 옷이 너무 두껍다 → 더움
  else score = Math.abs(temp - (min + max) / 2) * 0.1;

  if (styles.length > 0 && item.styles.length > 0 && !item.styles.some((s) => styles.includes(s))) score += 4;
  return score + (penalty?.(item) ?? 0) - familiarBonus(st?.n ?? 0);
}

export function pickBest(items: CatalogItem[], opts: PickOptions): CatalogItem | null {
  let best: CatalogItem | null = null;
  let bestScore = Infinity;
  for (const it of items) {
    if (opts.excluded.has(it.id)) continue; // 소거법
    const s = scoreItem(it, opts);
    if (s < bestScore) {
      bestScore = s;
      best = it;
    }
  }
  return best;
}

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
): OutfitRecommendation | null {
  const ws = windows.filter((w): w is WindowSummary => !!w);
  if (ws.length === 0) return null;

  const personalOffset = SENSITIVITY_OFFSET[profile.cold_sensitivity] + profile.temp_offset;
  const personal = ws.map((w) => {
    const base = w.feels + personalOffset;
    return base + outdoorOffset(profile.outdoor_time, base);
  });
  const cold = round1(Math.min(...personal));
  const warm = round1(Math.max(...personal));
  const gap = round1(warm - cold);
  const layering = ws.length > 1 && gap >= LAYERING_GAP;

  const rain = ws.some(isRainy);
  const snow = ws.some(isSnowy);
  const wet = rain || snow;
  const windy = ws.some((w) => w.wind >= WIND_STRONG);
  const maxPop = Math.max(...ws.map((w) => w.pop));

  const excluded = new Set(profile.excluded_items);
  const stats = profile.item_stats ?? {};
  const styles = profile.styles;
  const notes: string[] = [];

  // ── 아우터 ───────────────────────────────────────────────
  let outer: RecItem | null = null;
  if (cold < NO_OUTER_ABOVE) {
    const owned = profile.owned_outers.length
      ? OUTERS.filter((o) => profile.owned_outers.includes(o.id as OuterId))
      : OUTERS;
    const best = pickBest(owned, {
      temp: cold,
      styles,
      excluded,
      stats,
      penalty: (o) => (windy && !o.windproof ? 5 : 0),
    });
    if (best) {
      const reasons: string[] = [];
      if (windy && best.windproof) reasons.push("바람을 막아줘요");
      if (layering) reasons.push(`${Math.round(cold)}°C 시간대 대비, 따뜻할 땐 벗기`);
      const sh = stats[best.id]?.shift ?? 0;
      if (sh >= 1) reasons.push("내 것은 조금 얇은 편이라 감안했어요");
      else if (sh <= -1) reasons.push("내 것은 꽤 따뜻한 편이라 감안했어요");
      if (cold < best.range[0] + sh) reasons.push("가진 것 중 가장 따뜻해요 — 안에 한 겹 더");
      else if (cold > best.range[1] + sh) reasons.push("가진 것 중 가장 가벼워요");
      if (cold >= 20) reasons.push("아침저녁 걸치기용");
      outer = toRec(best, reasons.join(" · ") || undefined);
    } else {
      notes.push("추천할 수 있는 아우터가 없어요. 설정에서 보유 아우터를 추가해 주세요.");
    }
  }

  // ── 상의 (레이어링이면 따뜻한 시간대 쪽으로 가볍게) ─────────
  const topTemp = layering ? (cold + warm) / 2 : cold;
  const topItem = pickBest(TOPS, { temp: topTemp, styles, excluded, stats });
  const top = topItem ? toRec(topItem, layering ? "겉옷을 벗어도 괜찮은 두께" : undefined) : null;

  // ── 하의 (비/눈 → 어두운 색 우선) ──────────────────────────
  const bottomItem = pickBest(BOTTOMS, { temp: cold, styles, excluded, stats });
  const bottom = bottomItem
    ? wet
      ? toRec(bottomItem, "젖어도 티 덜 나는 어두운 색", `어두운 색 ${bottomItem.name}`)
      : toRec(bottomItem)
    : null;

  // ── 신발 (비/눈 → 방수 신발 우선) ──────────────────────────
  const shoesItem = pickBest(SHOES, {
    stats,
    temp: cold,
    styles,
    excluded,
    penalty: (s) => {
      if (wet) {
        if (!s.waterproof) return 20; // 방수 아닌 신발은 사실상 소거
        if (snow) return s.id === "shoes_waterproof_boots" ? 0 : 2;
        return 0;
      }
      return s.waterproof ? 3 : 0; // 맑은 날엔 일반 신발 우선
    },
  });
  const shoes = shoesItem
    ? toRec(
        shoesItem,
        wet && shoesItem.waterproof ? (snow ? "눈길 미끄럼·젖음 방지" : "비에 젖지 않게") : undefined,
      )
    : null;

  // ── 챙길 것 ─────────────────────────────────────────────
  const extras: RecItem[] = [];
  const addExtra = (key: keyof typeof EXTRAS, reason?: string) => {
    const it = EXTRAS[key];
    if (!excluded.has(it.id)) extras.push(toRec(it, reason));
  };
  if (wet || maxPop >= 60) addExtra("umbrella", snow ? "눈 예보" : `강수확률 ${maxPop}%`);
  else if (maxPop >= 30) addExtra("folding_umbrella", `강수확률 ${maxPop}%`);
  if (cold <= 4) addExtra("heat_inner");
  if (cold <= 5) addExtra("scarf", windy ? "바람이 목으로 들어와요" : undefined);
  if (cold <= 0) addExtra("gloves");
  if (cold <= -5) addExtra("beanie");
  if (cold <= -8) addExtra("hot_pack");
  if (warm >= 27) addExtra("sunscreen");
  if (layering && !outer) addExtra("light_layer", `기온 차 ${Math.round(gap)}°C`);

  // ── 안내 문구 ───────────────────────────────────────────
  if (snow) notes.push("눈 예보 — 방수·미끄럼 방지 신발과 어두운 하의를 우선했어요.");
  else if (rain) notes.push("비 예보 — 방수 신발과 어두운 하의를 우선했어요.");
  if (windy) notes.push("바람이 강해요 — 방풍 아우터를 우선했어요.");
  if (layering) notes.push(`출퇴근 체감 차이 ${Math.round(gap)}°C — 입고 벗기 쉬운 레이어링을 추천해요.`);
  if (cold < 20 && (profile.outdoor_time === "1h" || profile.outdoor_time === "3h"))
    notes.push(`바깥에 ${profile.outdoor_time === "3h" ? "오래" : "꽤"} 계셔서 더 춥게 보고 골랐어요.`);
  if (cold < 20 && profile.outdoor_time === "10m") notes.push("밖에 잠깐만 계셔서 조금 가볍게 골랐어요.");
  if (profile.owned_outers.length === 0 && cold < NO_OUTER_ABOVE)
    notes.push("보유 아우터를 등록하면 가진 옷 안에서만 골라 드려요.");

  return {
    effectiveTemp: cold,
    warmTemp: warm,
    personalOffset,
    layering,
    gap,
    flags: { rain, snow, windy },
    outer,
    top,
    bottom,
    shoes,
    extras,
    notes,
  };
}

/** 피드백 카드/로그용 한 줄 요약: "울코트 · 도톰한 니트 · 슬랙스 · 로퍼·구두" */
export function outfitOneLiner(r: Pick<OutfitRecommendation, "outer" | "top" | "bottom" | "shoes">): string {
  return [r.outer, r.top, r.bottom, r.shoes]
    .filter((x): x is RecItem => !!x)
    .map((x) => x.name)
    .join(" · ");
}
