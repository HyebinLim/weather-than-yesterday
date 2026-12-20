import type { HourlyWeather } from "@/lib/types";
import { hourKey, windowHours } from "@/lib/time";
import { feelsLike, round1 } from "./feelsLike";

/** 외출 시간대 하나의 요약 (기온·풍속·강수/적설만 추출) */
export interface WindowSummary {
  window: string;
  hours: number[];
  temp: number; // 평균 기온
  feels: number; // 평균 체감온도 (개인 보정 전)
  wind: number; // 최대 풍속 m/s
  pty: number; // 가장 '심한' 강수형태 (눈 > 비/눈 > 비 > 소나기 > 없음)
  pop: number; // 최대 강수확률
  pcp: number; // 강수량 합 mm
  sno: number; // 적설 합 cm
}

const PTY_RANK: Record<number, number> = { 0: 0, 4: 1, 1: 2, 2: 3, 3: 4 };

export function summarizeWindow(hourly: HourlyWeather, window: string): WindowSummary | null {
  const hours = windowHours(window);
  const rows = hours.map((h) => hourly[hourKey(h)]).filter(Boolean);
  if (rows.length === 0) return null;

  const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  let pty = 0;
  for (const r of rows) if ((PTY_RANK[r.pty] ?? 0) > (PTY_RANK[pty] ?? 0)) pty = r.pty;

  return {
    window,
    hours,
    temp: round1(avg(rows.map((r) => r.tmp))),
    feels: round1(avg(rows.map((r) => feelsLike(r.tmp, r.wsd, r.reh)))),
    wind: round1(Math.max(...rows.map((r) => r.wsd))),
    pty,
    pop: Math.max(...rows.map((r) => r.pop)),
    pcp: round1(rows.reduce((a, r) => a + r.pcp, 0)),
    sno: round1(rows.reduce((a, r) => a + r.sno, 0)),
  };
}

export const WIND_STRONG = 7; // m/s 이상: '바람 강함', 방풍 아우터 우선
export const WIND_GALE = 10; // m/s 이상: '강풍'

export function isRainy(s: WindowSummary): boolean {
  return s.pty === 1 || s.pty === 2 || s.pty === 4 || (s.pty === 0 && s.pop >= 60 && s.sno === 0);
}
export function isSnowy(s: WindowSummary): boolean {
  return s.pty === 3 || s.pty === 2 || s.sno > 0;
}
