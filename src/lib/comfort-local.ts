/**
 * 세부 피드백(손발·목 시림 / 실내가 더움)의 기기 저장본.
 * 서버(user_profiles.comfort, 0008)에 저장하는 게 기본이고, 0008 SQL 전이라 서버가 못 받을 때만
 * 여기에 쌓아 /api/today?comfort=e,i 로 넘긴다 — 게스트도 같은 규칙으로 동작한다.
 */
import type { Comfort, Feedback } from "@/lib/types";

export type FeedbackDetail = "extremities" | "body" | "indoor" | "outdoor";
const KEY = "wty:comfort";

export function readLocalComfort(): Comfort | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "null");
    return v && typeof v === "object" ? v : null;
  } catch {
    return null;
  }
}

/** 서버 규칙(0008)과 같게: 해당 태그 +1, '딱 맞았어'·반대 피드백이면 -0.5, 0~3 */
export function bumpLocalComfort(fb: Feedback, detail?: FeedbackDetail) {
  const c = readLocalComfort() ?? {};
  const clamp = (x: number) => Math.max(0, Math.min(3, x));
  const next: Comfort = {
    extremities: clamp((c.extremities ?? 0) + (fb === "cold" ? (detail === "extremities" ? 1 : 0) : -0.5)),
    indoor_hot: clamp((c.indoor_hot ?? 0) + (fb === "hot" ? (detail === "indoor" ? 1 : 0) : -0.5)),
  };
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {}
}

export const comfortQuery = () => {
  const c = readLocalComfort();
  return c && (c.extremities || c.indoor_hot) ? `comfort=${c.extremities ?? 0},${c.indoor_hot ?? 0}` : "";
};
