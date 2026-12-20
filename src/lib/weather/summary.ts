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

export function ptyLabel(s: WindowSummary): string {
  if (s.pty === 3) return "눈";
  if (s.pty === 2) return "비/눈";
  if (s.pty === 1) return "비";
  if (s.pty === 4) return "소나기";
  if (s.pop >= 60) return `강수확률 ${s.pop}%`;
  return "강수 없음";
}

/** "어제보다 체감 -4°C, 바람 강함" */
export function compareBriefing(
  today: (WindowSummary | null)[],
  yesterday: (WindowSummary | null)[],
): { text: string; feelsDiff: number | null; windDiff: number | null } {
  const pairs = today
    .map((t, i) => [t, yesterday[i]] as const)
    .filter((p): p is readonly [WindowSummary, WindowSummary] => !!p[0] && !!p[1]);

  const tags: string[] = [];
  const todayAll = today.filter((t): t is WindowSummary => !!t);
  const maxWind = Math.max(0, ...todayAll.map((t) => t.wind));

  if (pairs.length === 0) {
    const t = todayAll[0];
    return { text: t ? `오늘 체감 ${Math.round(t.feels)}°C (어제 데이터 없음)` : "날씨 정보를 불러오지 못했어요", feelsDiff: null, windDiff: null };
  }

  const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const feelsDiff = Math.round(avg(pairs.map(([t, y]) => t.feels - y.feels)));
  const windDiff = round1(avg(pairs.map(([t, y]) => t.wind - y.wind)));

  const head = feelsDiff === 0 ? "어제와 체감 비슷" : `어제보다 체감 ${feelsDiff > 0 ? "+" : ""}${feelsDiff}°C`;

  if (maxWind >= WIND_GALE) tags.push("강풍 주의");
  else if (maxWind >= WIND_STRONG || windDiff >= 2) tags.push("바람 강함");
  else if (windDiff <= -2) tags.push("바람 잦아듦");

  if (todayAll.some(isSnowy)) tags.push("눈 소식");
  else if (todayAll.some(isRainy)) tags.push("비 소식");

  return { text: [head, ...tags].join(", "), feelsDiff, windDiff };
}
