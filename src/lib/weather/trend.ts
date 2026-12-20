/**
 * 하루 중 비·눈이 언제 오고 그치는지 한 문장으로 (순수 함수).
 * 하늘의 자잘한 변화(맑음↔구름)는 말하지 않는다 — 옷차림을 바꾸는 건 비·눈이다.
 *   "맑다가 오후 5시부터 비가 와요, 우산 챙기세요."
 *   "지금 오는 비는 낮 12시쯤 그쳐요."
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

/** 7 → "오전 7시", 12 → "낮 12시", 15 → "오후 3시", 19 → "저녁 7시", 22 → "밤 10시" */
export function hourLabel(h: number): string {
  if (h < 12) return `오전 ${h}시`;
  if (h === 12) return "낮 12시";
  if (h < 18) return `오후 ${h - 12}시`;
  if (h < 21) return `저녁 ${h - 12}시`;
  return `밤 ${h - 12}시`;
}

export interface DayTrend {
  /** 비·눈 소식이 없으면 null */
  sentence: string | null;
  precip: "rain" | "snow" | null;
}

interface Run {
  from: number;
  to: number;
  wet: boolean;
  snow: boolean;
}

export function buildTrend(hourly: HourlyWeather, nowHour: number): DayTrend {
  const from = Math.max(6, nowHour);
  const hours: { h: number; c: Condition }[] = [];
  for (let h = from; h <= 23; h++) {
    const row = hourly[hourKey(h)];
    if (row) hours.push({ h, c: hourCondition(row) });
  }

  // 비/눈 오는 구간과 아닌 구간으로 나눈다
  const runs: Run[] = [];
  for (const { h, c } of hours) {
    const wet = c === "rain" || c === "snow";
    const last = runs[runs.length - 1];
    if (last && last.wet === wet) {
      last.to = h;
      last.snow ||= c === "snow";
    } else runs.push({ from: h, to: h, wet, snow: c === "snow" });
  }
  // 비 사이에 1시간만 멎는 건 '계속 온다'로 본다
  for (let i = 1; i < runs.length - 1; i++) {
    if (!runs[i].wet && runs[i].to === runs[i].from) {
      runs[i - 1].to = runs[i + 1].to;
      runs[i - 1].snow ||= runs[i + 1].snow;
      runs.splice(i, 2);
      i--;
    }
  }

  const wetRuns = runs.filter((r) => r.wet);
  if (!wetRuns.length) return { sentence: null, precip: null };

  const snow = wetRuns.some((r) => r.snow);
  const subj = snow ? "눈이" : "비가"; // ~가 와요
  const topic = snow ? "눈은" : "비는"; // 지금 오는 ~는
  const tip = snow ? "미끄럼 조심하세요" : "우산 챙기세요";

  let sentence: string;
  if (runs.length === 1) {
    sentence = `하루 종일 ${subj} 와요, ${tip}.`;
  } else if (runs[0].wet) {
    const stop = runs[1].from;
    sentence =
      wetRuns.length > 1
        ? `지금 오는 ${topic} ${hourLabel(stop)}쯤 그쳤다가 ${hourLabel(wetRuns[1].from)}부터 다시 와요, ${tip}.`
        : `지금 오는 ${topic} ${hourLabel(stop)}쯤 그쳐요.`;
  } else {
    const dry = runs[0];
    const before = worst(hours.filter((x) => x.h <= dry.to).map((x) => x.c));
    const lead = before === "cloudy" ? "흐리다가 " : before === "clear" ? "맑다가 " : "";
    const w = wetRuns[0];
    const until = runs.indexOf(w) < runs.length - 1 ? `${hourLabel(w.to + 1)} 전까지 ` : "";
    sentence = `${lead}${hourLabel(w.from)}부터 ${until}${subj} 와요, ${tip}.`;
  }
  return { sentence, precip: snow ? "snow" : "rain" };
}
