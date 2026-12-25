import type { OutfitRecommendation } from "@/lib/recommend/engine";
import type { ColdSensitivity, ItemStats } from "@/lib/types";
import type { AirQuality } from "@/lib/weather/air";
import type { Narrative } from "@/lib/weather/narrative";
import type { WindowSummary } from "@/lib/weather/summary";

export type WornSlot = "outer" | "top" | "bottom" | "legwear" | "shoes";

export interface WindowCompare {
  label: string; // "출근" | "퇴근"
  window: string;
  today: WindowSummary | null;
  yesterday: WindowSummary | null;
  personalFeels: number | null; // 개인 보정 반영 체감온도
}

/** 비교·추천 기준 시간: 첫 외출(기본) / 귀가 / 지금 */
export type Basis = "morning" | "evening" | "now";

export interface TodayView {
  basis: Basis;
  label: string; // "첫 외출" | "귀가" | "지금"
  time: string; // "07:30"
  narrative: Narrative | null;
  recommendation: OutfitRecommendation | null;
}

export interface TodayResponse {
  date: string;
  location: { lat: number; lon: number; nx: number; ny: number; usedDefault: boolean };
  narrative: Narrative | null;
  windows: WindowCompare[];
  recommendation: OutfitRecommendation | null;
  /** 기준 시간별 비교·추천 (narrative/recommendation 은 views.morning 과 같음) */
  views: Record<Basis, TodayView>;
  /** 초미세먼지 (에어코리아 미신청·실패면 null) */
  air: AirQuality | null;
  /** 하단 1탭 피드백 바의 대상 (위 피드백 카드가 없을 때) */
  quickFeedback: { date: string; when: "today" | "yesterday" } | null;
  pendingFeedback: {
    date: string;
    /** "오늘"(퇴근 시간 이후) 또는 "어제" */
    when: "today" | "yesterday";
    effectiveTemp: number;
    outfit: string;
    /** 추천했던 옷 — '다르게 입었어'에서 바꾼 것만 고르게 */
    rec: Record<WornSlot, { id: string; name: string } | null>;
  } | null;
  profile: { cold_sensitivity: ColdSensitivity; temp_offset: number; item_stats: ItemStats; skirt_ok: boolean; excluded_items: string[] };
  /** 피드백을 준 날 수 — 2주(14일) 동안 '알아가는 중' 표시 */
  learnedDays: number;
  sources: { today: string; yesterday: string | null };
}

export type TodayError = { error: "unauthorized" | "needs_onboarding" | "weather_unavailable" | "bad_request"; message?: string };
