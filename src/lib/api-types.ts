import type { OutfitRecommendation } from "@/lib/recommend/engine";
import type { ColdSensitivity, OuterId } from "@/lib/types";
import type { Narrative } from "@/lib/weather/narrative";
import type { WindowSummary } from "@/lib/weather/summary";

export interface WindowCompare {
  label: string; // "출근" | "퇴근"
  window: string;
  today: WindowSummary | null;
  yesterday: WindowSummary | null;
  personalFeels: number | null; // 개인 보정 반영 체감온도
}

export interface TodayResponse {
  date: string;
  location: { lat: number; lon: number; nx: number; ny: number; usedDefault: boolean };
  narrative: Narrative | null;
  windows: WindowCompare[];
  recommendation: OutfitRecommendation | null;
  pendingFeedback: {
    date: string;
    /** "오늘"(퇴근 시간 이후) 또는 "어제" */
    when: "today" | "yesterday";
    effectiveTemp: number;
    outfit: string;
    /** 추천했던 아우터 — '다르게 입었어'에서 비교 기준 */
    recOuter: { id: string; name: string } | null;
  } | null;
  profile: { cold_sensitivity: ColdSensitivity; temp_offset: number; owned_outers: OuterId[] };
  sources: { today: string; yesterday: string | null };
}

export type TodayError = { error: "unauthorized" | "needs_onboarding" | "weather_unavailable" | "bad_request"; message?: string };
