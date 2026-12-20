/**
 * 날씨 브리핑을 친근한 문장으로 만든다 (규칙 기반 템플릿, 순수 함수).
 * 출퇴근 시간대를 합쳐 '오늘 외출하는 동안'의 날씨 하나로 이야기한다.
 * 같은 날엔 같은 문장, 날마다 표현이 조금씩 달라지도록 날짜로 문구를 고른다.
 */
import type { HourlyWeather } from "@/lib/types";
import { hourKey } from "@/lib/time";
import { isRainy, isSnowy, WIND_GALE, WIND_STRONG, type WindowSummary } from "./summary";
import { buildTrend, hourCondition, worst, type Condition, type TrendSlot } from "./trend";

export type Tone = "freezing" | "cold" | "cool" | "mild" | "warm" | "hot";

export interface Narrative {
  headline: string;
  body: string;
  facts: string;
  tone: Tone;
  /** 카드 배경용: 남은 외출 시간대 중 가장 '궂은' 날씨 */
  condition: Condition;
  /** 3시간 간격 날씨 변화 (지금 이후) */
  trend: TrendSlot[];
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

function windWord(w: number) {
  if (w >= WIND_GALE) return "매우 강함";
  if (w >= WIND_STRONG) return "강함";
  if (w >= 4) return "보통";
  return "약함";
}

const range = (a: number, b: number) => (a === b ? `${a}°` : `${a}° ~ ${b}°`);

export function buildNarrative(
  today: (WindowSummary | null)[],
  yesterday: (WindowSummary | null)[],
  date: string,
  opts: NarrativeOptions = {},
): Narrative | null {
  const ts = today.filter((t): t is WindowSummary => !!t);
  if (ts.length === 0) return null;
  const seed = seedOf(date);

  const tMin = r(Math.min(...ts.map((t) => t.temp)));
  const tMax = r(Math.max(...ts.map((t) => t.temp)));
  const fMin = r(Math.min(...ts.map((t) => t.feels)));
  const fMax = r(Math.max(...ts.map((t) => t.feels)));
  const wind = Math.max(...ts.map((t) => t.wind));
  const pop = Math.max(...ts.map((t) => t.pop));
  const snowIdx = today.map((t) => !!t && isSnowy(t));
  const rainIdx = today.map((t) => !!t && !isSnowy(t) && isRainy(t));
  const snow = snowIdx.some(Boolean);
  const rain = rainIdx.some(Boolean);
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
  const yFeelsMin = pairs.length ? r(Math.min(...pairs.map(([, y]) => y.feels))) : null;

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

  // ── 본문 ──────────────────────────────────────────────
  const s: string[] = [];
  const opener = pick(["외출 시간대 기온은", "오늘 나가 있는 동안 기온은", "출퇴근길 기온은"], seed, 1);
  s.push(tMin === tMax ? `${opener} ${tMin}°C 정도예요.` : `${opener} ${tMin}°C에서 ${tMax}°C 사이예요.`);

  if (wind >= WIND_GALE) s.push(`바람이 아주 강해서(최대 ${wind}m/s) 체감은 ${fMin}°C까지 떨어져요.`);
  else if (wind >= WIND_STRONG) s.push(`바람이 강해서 체감은 ${fMin}°C까지 내려가요.`);
  else if (fMax - tMax >= 2) s.push(`습해서 체감은 ${fMax}°C까지 올라가요.`);
  else if (tMin - fMin >= 2)
    s.push(`바람이 조금 불어서 체감은 ${fMin === fMax ? `${fMin}°C` : `${fMin}°C에서 ${fMax}°C`} 정도예요.`);
  else s.push(pick(["바람이 거의 없어서 체감도 기온과 비슷해요.", "바람은 잔잔해서 느끼는 온도도 비슷해요."], seed, 2));

  const when = (idx: boolean[]) => (idx[0] && idx[1] ? "하루 종일" : idx[0] ? "아침에" : "저녁에");
  const anySnow = snow || trend?.precip === "snow";
  const anyRain = rain || trend?.precip === "rain";
  if (trend?.sentence) {
    // 하루 변화가 있으면 그걸로 설명하고 챙길 것을 덧붙인다
    s.push(trend.sentence);
    if (anySnow) s.push("길이 미끄러우니 조심하세요.");
    else if (anyRain) s.push("우산 꼭 챙기세요.");
    else if (pop >= 30) s.push(`비 올 확률이 ${pop}% 정도라 작은 우산이 있으면 든든해요.`);
  } else if (snow) s.push(`${when(snowIdx)} 눈 소식이 있어요. 길이 미끄러우니 조심하세요.`);
  else if (rain) s.push(`${when(rainIdx)} 비 소식이 있어요. 우산 꼭 챙기세요.`);
  else if (pop >= 30) s.push(`비 올 확률이 ${pop}% 정도라 작은 우산이 있으면 든든해요.`);
  else s.push(pick(["비나 눈 소식은 없어요.", "비 소식 없이 맑게 지나갈 것 같아요."], seed, 3));

  const advice =
    fMin <= -5
      ? "단단히 껴입고 나가세요"
      : fMin <= 0
        ? "여전히 영하니까 따뜻하게 입고 나가세요"
        : fMin <= 8
          ? "아직 쌀쌀하니 겉옷 꼭 챙기세요"
          : fMin <= 16
            ? "가벼운 겉옷 하나 있으면 좋아요"
            : fMax <= 26
              ? "가볍게 입고 나가기 좋은 날이에요"
              : "최대한 시원하게 입으세요";
  if (feelsDiff !== null && yFeelsMin !== null && Math.abs(feelsDiff) >= 2) {
    const yWhen = pairs.length > 1 ? "어제 이맘때" : "어제 같은 시간";
    s.push(
      feelsDiff > 0
        ? `${yWhen}(체감 ${yFeelsMin}°C)보다는 한결 낫지만, ${advice}.`
        : `${yWhen}(체감 ${yFeelsMin}°C)보다 쌀쌀해졌어요. ${advice}.`,
    );
  } else {
    s.push(`${advice}.`);
  }

  if (ts.length > 1 && fMax - fMin >= 8) s.push(`아침저녁 기온 차가 ${fMax - fMin}도나 나니 벗기 쉽게 겹쳐 입으세요.`);

  const precipWord = snow ? "눈" : rain ? "비" : pop >= 30 ? `강수확률 ${pop}%` : "강수 없음";
  return {
    headline,
    body: s.join(" "),
    facts: `기온 ${range(tMin, tMax)} · 체감 ${range(fMin, fMax)} · 바람 ${windWord(wind)} · ${precipWord}`,
    tone,
    condition,
    trend: trend?.slots ?? [],
    feelsDiff,
  };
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
