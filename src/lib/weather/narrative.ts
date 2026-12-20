/**
 * 날씨 브리핑을 친근한 문장으로 만든다 (규칙 기반 템플릿, 순수 함수).
 * 출퇴근 시간대를 합쳐 '오늘 외출하는 동안'의 날씨 하나로 이야기한다.
 * 같은 날엔 같은 문장, 날마다 표현이 조금씩 달라지도록 날짜로 문구를 고른다.
 */
import type { HourlyWeather } from "@/lib/types";
import { hourKey } from "@/lib/time";
import { isRainy, isSnowy, WIND_GALE, WIND_STRONG, type WindowSummary } from "./summary";
import { buildTrend, hourCondition, worst, type Condition } from "./trend";

export type Tone = "freezing" | "cold" | "cool" | "mild" | "warm" | "hot";

export interface Narrative {
  headline: string;
  body: string;
  tone: Tone;
  /** 카드 배경용: 남은 외출 시간대 중 가장 '궂은' 날씨 */
  condition: Condition;
  feelsDiff: number | null;
}

export interface NarrativeOptions {
  /** 오늘 시간별 예보 — 있으면 하루 날씨 변화 문장과 아이콘 줄을 만든다 */
  hourly?: HourlyWeather;
  /** 지금 시각(KST, 0-23). 이미 지난 시간은 변화 설명에서 뺀다 */
  nowHour?: number;
}

const r = (n: number) => {
  const v = Math.round(n);
  return Object.is(v, -0) ? 0 : v;
};

function seedOf(date: string): number {
  let h = 0;
  for (const c of date) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h;
}
const pick = <T,>(options: T[], seed: number, salt: number) => options[(seed + salt) % options.length];

/** 실제 체감(개인 보정 전) 기준 색 톤 — 어제와의 차이가 아니라 '오늘 얼마나 추운지' */
export function toneOf(feelsMin: number, feelsMax: number): Tone {
  if (feelsMin <= -5) return "freezing";
  if (feelsMin <= 5) return "cold";
  if (feelsMin <= 15) return "cool";
  if (feelsMax <= 22) return "mild";
  if (feelsMax <= 27) return "warm";
  return "hot";
}

export function buildNarrative(
  today: (WindowSummary | null)[],
  yesterday: (WindowSummary | null)[],
  date: string,
  opts: NarrativeOptions = {},
): Narrative | null {
  const ts = today.filter((t): t is WindowSummary => !!t);
  if (ts.length === 0) return null;
  const seed = seedOf(date);

  const fMin = r(Math.min(...ts.map((t) => t.feels)));
  const fMax = r(Math.max(...ts.map((t) => t.feels)));
  const wind = Math.max(...ts.map((t) => t.wind));
  const pop = Math.max(...ts.map((t) => t.pop));
  const snow = ts.some(isSnowy);
  const rain = !snow && ts.some(isRainy);
  const tone = toneOf(fMin, fMax);

  const nowHour = opts.nowHour ?? 0;
  const trend = opts.hourly ? buildTrend(opts.hourly, nowHour) : null;
  const condition = cardCondition(ts, opts.hourly, nowHour, snow, rain);

  // 어제 같은 시간대와 체감 비교 (둘 다 있는 시간대만)
  const pairs = today
    .map((t, i) => [t, yesterday[i]] as const)
    .filter((p): p is readonly [WindowSummary, WindowSummary] => !!p[0] && !!p[1]);
  const feelsDiff = pairs.length
    ? r(pairs.reduce((a, [t, y]) => a + (t.feels - y.feels), 0) / pairs.length)
    : null;

  // ── 헤드라인 ───────────────────────────────────────────
  let headline: string;
  let emoji: string;
  if (feelsDiff === null) {
    headline = {
      freezing: "오늘은 꽁꽁 언 날씨예요",
      cold: "오늘은 꽤 추운 날이에요",
      cool: "오늘은 쌀쌀한 날이에요",
      mild: "오늘은 선선하고 좋은 날이에요",
      warm: "오늘은 따뜻한 날이에요",
      hot: "오늘은 더운 날이에요",
    }[tone];
    emoji = tone === "hot" ? "🥵" : tone === "freezing" || tone === "cold" ? "🥶" : "🙂";
  } else if (Math.abs(feelsDiff) <= 1) {
    headline = pick(["어제랑 비슷한 날씨예요", "어제와 거의 같은 날씨예요"], seed, 0);
    emoji = "🙂";
  } else if (feelsDiff < 0) {
    const n = -feelsDiff;
    headline = fMax >= 22 ? `어제보다 ${n}도 선선해요` : `어제보다 ${n}도 더 추워요`;
    emoji = fMax >= 22 ? "😌" : "🥶";
  } else {
    headline =
      fMin >= 22 ? `어제보다 ${feelsDiff}도 더 더워요` : fMin <= 10 ? `어제보다 ${feelsDiff}도 덜 추워요` : `어제보다 ${feelsDiff}도 따뜻해요`;
    emoji = fMin >= 22 ? "🥵" : "🙂";
  }
  if (snow) emoji = "❄️";
  else if (rain) emoji = "☔";
  if (wind >= WIND_STRONG) {
    headline += feelsDiff !== null && feelsDiff < -1 ? ", 바람까지 세요" : ", 바람이 세요";
    if (!snow && !rain) emoji = "💨";
  }
  headline += ` ${emoji}`;

  // ── 본문: 핵심 온도 하나 + 특이사항만 ──────────────────────
  const s: string[] = [];
  const am = ts.length > 1 ? r(ts[0].feels) : null;
  const pm = ts.length > 1 ? r(ts[ts.length - 1].feels) : null;
  if (am !== null && pm !== null && Math.abs(pm - am) >= 8) {
    s.push(`아침 체감 ${am}°C → 저녁 ${pm}°C, 벗기 쉽게 겹쳐 입으세요.`);
  } else if (fMin >= 22) {
    s.push(`가장 더울 때 체감 ${fMax}°C.`);
  } else {
    s.push(`가장 추울 때 체감 ${fMin}°C.`);
  }

  if (trend?.sentence) s.push(trend.sentence);
  else if (snow) s.push("눈 소식이 있어요, 미끄럼 조심하세요.");
  else if (rain) s.push("비 소식이 있어요, 우산 챙기세요.");
  else if (pop >= 30) s.push(`비 올 확률 ${pop}%, 작은 우산 하나 챙기세요.`);

  if (wind >= WIND_GALE) s.push(`바람이 아주 세요(${wind}m/s).`);
  else if (wind >= WIND_STRONG) s.push("바람이 세서 더 춥게 느껴져요.");

  return { headline, body: s.join(" "), tone, condition, feelsDiff };
}

function cardCondition(
  ts: WindowSummary[],
  hourly: HourlyWeather | undefined,
  nowHour: number,
  snow: boolean,
  rain: boolean,
): Condition {
  if (hourly) {
    const outing = ts.flatMap((t) => t.hours);
    const upcoming = outing.filter((h) => h >= nowHour);
    const hours = upcoming.length ? upcoming : [nowHour];
    const conds = hours.map((h) => hourly[hourKey(h)]).filter(Boolean).map(hourCondition);
    if (conds.length) return worst(conds);
  }
  return snow ? "snow" : rain ? "rain" : "clear";
}
