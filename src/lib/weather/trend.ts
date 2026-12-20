/**
 * 하루 날씨 변화(맑음 → 흐림 → 비 …)를 시간별 예보에서 뽑는다. 순수 함수.
 *  - slots: 3시간 간격 아이콘 줄 (지금 이후만)
 *  - sentence: "오전엔 맑다가 오후부터 차츰 비가 와요." 같은 한 문장
 */
import type { HourWeather, HourlyWeather } from "@/lib/types";
import { hourKey } from "@/lib/time";

export type Condition = "clear" | "partly" | "cloudy" | "rain" | "snow";

const SEVERITY: Record<Condition, number> = { clear: 0, partly: 1, cloudy: 2, rain: 3, snow: 4 };

export function hourCondition(h: HourWeather): Condition {
  if (h.pty === 3 || h.sno > 0) return "snow";
  if (h.pty === 1 || h.pty === 2 || h.pty === 4 || h.pop >= 60) return "rain";
  if (h.sky === 4) return "cloudy";
  if (h.sky === 3) return "partly";
  return "clear";
}

export function worst(conds: Condition[]): Condition {
  return conds.reduce<Condition>((a, c) => (SEVERITY[c] > SEVERITY[a] ? c : a), "clear");
}

export interface TrendSlot {
  hour: number;
  cond: Condition;
  temp: number;
}

export interface DayTrend {
  slots: TrendSlot[];
  sentence: string | null;
  precip: "rain" | "snow" | null;
}

// "지금은 ○○다가" / "오후 1시부터 ○○고" / "저녁 6시부터 ○○요"
const AS_START: Record<Condition, string> = {
  clear: "맑다가",
  partly: "구름이 조금 있다가",
  cloudy: "흐리다가",
  rain: "비가 오다가",
  snow: "눈이 오다가",
};
const AS_MIDDLE: Record<Condition, string> = {
  clear: "맑고",
  partly: "구름이 조금 끼고",
  cloudy: "흐리고",
  rain: "비가 오고",
  snow: "눈이 오고",
};
function asEnd(c: Condition, prev: Condition): string {
  const wasWet = SEVERITY[prev] >= 3;
  if (c === "clear") return wasWet ? "그치고 맑아져요" : "맑게 개요";
  if (c === "partly") return wasWet ? "그치고 구름만 조금 남아요" : "구름이 조금 생겨요";
  if (c === "cloudy") return wasWet ? "그치고 흐려요" : "차츰 흐려져요";
  if (c === "rain") return "비가 내려요";
  return "눈이 내려요";
}
const ALL_DAY: Record<Condition, string> = {
  clear: "오늘은 하루 종일 맑아요.",
  partly: "구름이 조금 낀 하루예요.",
  cloudy: "하루 종일 흐린 날이에요.",
  rain: "하루 종일 비 소식이 있어요.",
  snow: "하루 종일 눈 소식이 있어요.",
};

/** 7 → "오전 7시", 12 → "낮 12시", 15 → "오후 3시", 19 → "저녁 7시", 22 → "밤 10시" */
export function hourLabel(h: number): string {
  if (h < 12) return `오전 ${h}시`;
  if (h === 12) return "낮 12시";
  if (h < 18) return `오후 ${h - 12}시`;
  if (h < 21) return `저녁 ${h - 12}시`;
  return `밤 ${h - 12}시`;
}

/** 문장용: 맑음/구름조금은 같은 '갬'으로 묶어서 사소한 변화는 말하지 않는다 */
const coarse = (c: Condition): Condition => (c === "partly" ? "clear" : c);

interface Run {
  from: number;
  cond: Condition;
  len: number;
}

/** 시간별 날씨를 연속 구간으로 묶고, 비/눈이 아닌 1시간짜리 구간은 앞 구간에 흡수한다 */
function runsOf(hours: { h: number; c: Condition }[]): Run[] {
  const runs: Run[] = [];
  for (const { h, c } of hours) {
    const last = runs[runs.length - 1];
    if (last && last.cond === c) last.len++;
    else runs.push({ from: h, cond: c, len: 1 });
  }
  const merged: Run[] = [];
  for (const r of runs) {
    const last = merged[merged.length - 1];
    if (last && r.len < 2 && SEVERITY[r.cond] < 3) last.len += r.len;
    else if (last && last.cond === r.cond) last.len += r.len;
    else merged.push({ ...r });
  }
  return merged;
}

export function buildTrend(hourly: HourlyWeather, nowHour: number): DayTrend {
  const condAt = (h: number) => (hourly[hourKey(h)] ? hourCondition(hourly[hourKey(h)]) : null);

  // 3시간 간격 아이콘 줄: 지금 시각이 포함된 칸부터
  const slots: TrendSlot[] = [];
  for (let h = 6; h <= 21; h += 3) {
    if (h + 3 <= nowHour) continue;
    const conds = [h, h + 1, h + 2].map(condAt).filter((c): c is Condition => !!c);
    const row = hourly[hourKey(h)];
    if (conds.length && row) slots.push({ hour: h, cond: worst(conds), temp: Math.round(row.tmp) });
  }

  // 지금(또는 아침 6시)부터 밤까지 시간별 변화
  const from = Math.max(6, nowHour);
  const hours: { h: number; c: Condition }[] = [];
  for (let h = from; h <= 23; h++) {
    const c = condAt(h);
    if (c) hours.push({ h, c: coarse(c) });
  }
  let runs = runsOf(hours);
  // 'partly'만 있는 날은 구름 조금으로 말한다
  if (runs.length === 1 && hours.some(({ h }) => condAt(h) === "partly") && runs[0].cond === "clear") {
    const partlyCount = hours.filter(({ h }) => condAt(h) === "partly").length;
    if (partlyCount * 2 >= hours.length) runs = [{ ...runs[0], cond: "partly" }];
  }

  const precip = runs.some((r) => r.cond === "snow") ? "snow" : runs.some((r) => r.cond === "rain") ? "rain" : null;
  const first = nowHour >= 6 ? "지금은" : "아침엔";

  let sentence: string | null = null;
  if (runs.length === 1) sentence = ALL_DAY[runs[0].cond];
  else if (runs.length === 2) {
    const [a, b] = runs;
    sentence = `${first} ${AS_START[a.cond]} ${hourLabel(b.from)}부터 ${asEnd(b.cond, a.cond)}.`;
  } else if (runs.length >= 3) {
    const [a, b, c] = runs;
    sentence = `${first} ${AS_START[a.cond]} ${hourLabel(b.from)}부터 ${AS_MIDDLE[b.cond]}, ${hourLabel(c.from)}부터 ${asEnd(c.cond, b.cond)}.`;
  }
  return { slots, sentence, precip };
}
