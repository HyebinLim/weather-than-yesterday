/**
 * 날씨 브리핑을 친근한 문장으로 만든다 (규칙 기반 템플릿, 순수 함수).
 * 출퇴근 시간대를 합쳐 '오늘 외출하는 동안'의 날씨 하나로 이야기한다.
 * 같은 날엔 같은 문장, 날마다 표현이 조금씩 달라지도록 날짜로 문구를 고른다.
 */
import type { HourlyWeather } from "@/lib/types";
import { hourKey } from "@/lib/time";
import { isRainy, isSnowy, WIND_GALE, WIND_STRONG, type WindowSummary } from "./summary";
import { isDusty, PM25_LABEL, type AirQuality } from "./air";
import { partOfDay } from "@/lib/recommend/engine";
import { buildTrend, hourCondition, worst, type Condition } from "./trend";

export type Tone = "freezing" | "cold" | "cool" | "mild" | "warm" | "hot";

export interface Stat {
  key: "feels" | "yesterday" | "wind" | "precip";
  icon: string;
  label: string;
  value: string;
  sub?: string;
}

/** 2층 특이사항 배지 (평범한 조건은 만들지 않는다) */
export interface Badge {
  key: "wind" | "precip" | "gap" | "dust";
  icon: string;
  text: string;
}

export interface Narrative {
  headline: string;
  /** 1층 결론 한 줄: "어제 07:30보다 9°C 추워요" */
  conclusion: string;
  /** 1층 하루 흐름 숫자 (체감): [오전, 가장 추운/더운 때] — 오늘 값과 어제 같은 시간대 값 */
  compare: { points: { label: string; today: number; yesterday: number | null }[] };
  badges: Badge[];
  body: string;
  /** 핵심 온도 한 문장 (음성 안내용 — 화면에선 카드로 보여 줌) */
  keyLine: string;
  stats: Stat[];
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
  /** 비교 기준 시각 "07:30" — 타일·문장에 "어제 07:30"처럼 표시 (없으면 "이맘때") */
  timeLabel?: string;
  /** 초미세먼지 — 나쁨 이상이면 본문에 한 줄 */
  air?: AirQuality | null;
  /** 하루(오전~저녁 외출 시간대) 체감 차 — 8°C 이상이면 '일교차' 배지 */
  dayGap?: number;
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
  // 헤드라인과 카드가 같은 숫자를 말하도록: 추운 날은 가장 추울 때끼리, 더운 날은 가장 더울 때끼리 비교
  const hot = fMin >= 22;
  // 하루 중 가장 추운(더운 날은 가장 더운) 시간대 — 어제도 '같은 시간대'와 비교
  let keyIdx = -1;
  today.forEach((t, i) => {
    if (t && (keyIdx < 0 || (hot ? t.feels > today[keyIdx]!.feels : t.feels < today[keyIdx]!.feels))) keyIdx = i;
  });
  const keyWin = today[keyIdx]!;
  const key = r(keyWin.feels);
  const yWin = yesterday[keyIdx] ?? null;
  const yKey = yWin ? r(yWin.feels) : null;
  const feelsDiff = yKey === null ? null : key - yKey;
  // 같은 시간대의 '기온'도 함께 (체감과 섞이지 않게 따로 표시)
  const tKey = r(keyWin.temp);
  const tY = yWin ? r(yWin.temp) : null;
  const multi = ts.length > 1;
  const at = opts.timeLabel ?? (multi ? partOfDay(keyWin.hours[0] ?? 8) : null);
  const todayLabel = at ? `오늘 ${at}` : hot ? "가장 더울 때" : "가장 추울 때";
  const yLabel = at ? `어제 ${at}` : "어제 이맘때";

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
    headline = pick(["어제랑 체감이 비슷해요", "어제와 체감이 거의 같아요"], seed, 0);
    emoji = "🙂";
  } else if (feelsDiff < 0) {
    const n = -feelsDiff;
    headline = fMax >= 22 ? `어제보다 체감 ${n}도 선선해요` : `어제보다 체감 ${n}도 더 추워요`;
    emoji = fMax >= 22 ? "😌" : "🥶";
  } else {
    headline =
      fMin >= 22
        ? `어제보다 체감 ${feelsDiff}도 더 더워요`
        : fMin <= 10
          ? `어제보다 체감 ${feelsDiff}도 덜 추워요`
          : `어제보다 체감 ${feelsDiff}도 따뜻해요`;
    emoji = fMin >= 22 ? "🥵" : "🙂";
  }
  if (snow) emoji = "❄️";
  else if (rain) emoji = "☔";
  if (wind >= WIND_STRONG) {
    headline += feelsDiff !== null && feelsDiff < -1 ? ", 바람까지 세요" : ", 바람이 세요";
    if (!snow && !rain) emoji = "💨";
  }
  headline += ` ${emoji}`;

  // ── 1층 결론 ─────────────────────────────────────────────
  const warmerWord = (d: number) => (fMin >= 22 ? "더 더워요" : fMin <= 10 ? `${d}°C 덜 추워요` : `${d}°C 따뜻해요`);
  let conclusion: string;
  let points: Narrative["compare"]["points"];
  const first = today.findIndex((t) => !!t);
  if (multi && first >= 0 && keyIdx !== first) {
    // 하루 흐름: 어제 같은 시간대 대비 오전 + 오후·저녁 급변
    const amT = r(today[first]!.feels);
    const amY = yesterday[first] ? r(yesterday[first]!.feels) : null;
    const amDiff = amY === null ? null : amT - amY;
    const change = key - amT; // 오전 → 가장 추운(더운) 때
    const when = at!;
    const swing =
      change <= -5 ? `${when}엔 ${-change}°C 뚝 떨어져요` : change >= 5 ? `${when}엔 ${change}°C 올라가요` : null;
    if (amDiff !== null && Math.abs(amDiff) >= 3) {
      conclusion =
        amDiff < 0
          ? `어제보다 ${-amDiff}°C ${fMax >= 22 ? "선선해요" : "더 추워요"}`
          : `어제보다 ${fMin >= 22 ? `${amDiff}°C 더 더워요` : warmerWord(amDiff)}`;
      if (change <= -5) conclusion += `, ${when}엔 더 떨어져요`;
    } else if (swing) conclusion = amDiff === null ? `오전 ${amT}°, ${swing}` : `오전은 어제와 비슷, ${swing}`;
    else conclusion = amDiff === null ? headline.replace(/ \S+$/, "") : "어제와 체감이 비슷해요";
    points = [
      { label: partOfDay(today[first]!.hours[0] ?? 8), today: amT, yesterday: amY },
      { label: when, today: key, yesterday: yKey },
    ];
  } else {
    const since = opts.timeLabel ? `어제 ${opts.timeLabel}` : "어제";
    if (feelsDiff === null) conclusion = headline.replace(/ \S+$/, "");
    else if (Math.abs(feelsDiff) <= 1) conclusion = `${since}${opts.timeLabel ? "과" : "와"} 체감이 비슷해요`;
    else if (feelsDiff < 0) conclusion = `${since}보다 ${-feelsDiff}°C ${fMax >= 22 ? "선선해요" : "더 추워요"}`;
    else conclusion = `${since}보다 ${fMin >= 22 ? `${feelsDiff}°C 더워요` : warmerWord(feelsDiff)}`;
    points = [{ label: opts.timeLabel ?? (multi ? at! : "오늘"), today: key, yesterday: yKey }];
  }
  conclusion += ` ${emoji}`;

  // ── 2층 특이사항: 눈에 띄는 것만 ───────────────────────────
  const badges: Badge[] = [];
  const yWind = pairs.length ? Math.max(...pairs.map(([, y]) => y.wind)) : null;
  if (wind >= WIND_GALE) badges.push({ key: "wind", icon: "💨", text: "강풍" });
  else if (wind >= WIND_STRONG) badges.push({ key: "wind", icon: "💨", text: "바람 셈" });
  else if (yWind !== null && wind >= 4 && wind - yWind >= 3) badges.push({ key: "wind", icon: "💨", text: "어제보다 바람 셈" });
  const precipSoon = trend?.precip ?? null;
  if (snow || precipSoon === "snow") badges.push({ key: "precip", icon: "❄️", text: pop >= 30 ? `눈 ${pop}%` : "눈" });
  else if (rain || precipSoon === "rain") badges.push({ key: "precip", icon: "☂️", text: pop >= 30 ? `비 ${pop}%` : "비" });
  else if (pop >= 30) badges.push({ key: "precip", icon: "☂️", text: `비·눈 ${pop}%` });
  const gapDeg = r(Math.max(opts.dayGap ?? 0, ts.length > 1 ? fMax - fMin : 0));
  if (gapDeg >= 8) badges.push({ key: "gap", icon: "↕", text: `일교차 ${gapDeg}°` });
  if (isDusty(opts.air)) badges.push({ key: "dust", icon: "😷", text: `초미세 ${PM25_LABEL[opts.air!.grade]}` });

  // ── 미니 카드: 체감 / 어제 이맘때 / 바람 / 비·눈 ─────────────────
  const am = ts.length > 1 ? r(ts[0].feels) : null;
  const pm = ts.length > 1 ? r(ts[ts.length - 1].feels) : null;
  const bigGap = am !== null && pm !== null && Math.abs(pm - am) >= 8;

  const stats: Stat[] = [
    bigGap
      ? { key: "feels", icon: "🌡️", label: "아침 → 저녁", value: `${am}° → ${pm}°` }
      : { key: "feels", icon: "🌡️", label: todayLabel, value: `${key}°`, sub: `체감 · 기온 ${tKey}°` },
    yKey === null
      ? { key: "yesterday", icon: "🕒", label: yLabel, value: "–", sub: "기록 없음" }
      : { key: "yesterday", icon: "🕒", label: yLabel, value: `${yKey}°`, sub: `체감 · 기온 ${tY}°` },
    { key: "wind", icon: "💨", label: "바람", value: windWord(wind), sub: windVsYesterday(wind, pairs) },
    {
      key: "precip",
      icon: snow || trend?.precip === "snow" ? "❄️" : "☂️",
      label: "비·눈",
      value: snow ? "눈" : rain ? "비" : trend?.precip === "snow" ? "눈" : trend?.precip === "rain" ? "비" : pop >= 30 ? `${pop}%` : "없음",
      sub: pop > 0 ? `확률 ${pop}%` : undefined,
    },
  ];
  // 값이 같으면 sub 중복 제거 (예: "30%" / "확률 30%")
  if (stats[3].value === `${pop}%`) stats[3].sub = "확률";

  // ── 본문: 2~3문장 — ① 어제와 비교 ② 하늘·비·바람 ③ 옷차림 한마디 ──────────
  const keyLine = bigGap
    ? `아침 체감 ${am}°C에서 저녁 ${pm}°C.`
    : `${at ? `오늘 ${at}` : `가장 ${hot ? "더울" : "추울"} 때`} 체감 ${key}°C, 기온 ${tKey}°C.`;
  const s: string[] = [];
  s.push(compareLine(key, yKey, hot, tone, seed, at));
  if (trend?.sentence) s.push(trend.sentence);
  else if (snow) s.push("눈 소식이 있어요, 미끄럼 조심하세요.");
  else if (rain) s.push("비 소식이 있어요, 우산 챙기세요.");
  else if (pop >= 30) s.push(`비 올 확률이 ${pop}%라 작은 우산 하나 챙기세요.`);
  else s.push(skyLine(condition, wind, seed));
  if (wind >= WIND_GALE) s.push("바람이 아주 세니 모자나 후드가 있으면 좋아요.");
  else if (wind >= WIND_STRONG && (trend?.sentence || snow || rain || pop >= 30))
    s.push("바람도 세서 숫자보다 더 춥게 느껴져요.");
  if (isDusty(opts.air)) s.push(`초미세먼지가 ${PM25_LABEL[opts.air!.grade]}이라 마스크를 챙기세요.`);
  s.push(bigGap ? `아침저녁 차이가 ${Math.abs(pm! - am!)}도라 벗기 쉽게 겹쳐 입으세요.` : adviceOf(fMin, fMax));

  return {
    headline,
    conclusion,
    compare: { points },
    badges,
    body: s.join(" "),
    keyLine,
    stats,
    tone,
    condition,
    feelsDiff,
  };
}

function windWord(w: number) {
  if (w >= WIND_GALE) return "매우 강함";
  if (w >= WIND_STRONG) return "강함";
  if (w >= 4) return "보통";
  return "약함";
}

/** 어제 같은 시간대와 최대 풍속 비교 (차이가 1.5m/s 이상일 때만 다르다고 말함) */
function windVsYesterday(wind: number, pairs: readonly (readonly [WindowSummary, WindowSummary])[]) {
  if (!pairs.length) return `${wind}m/s`;
  const d = wind - Math.max(...pairs.map(([, y]) => y.wind));
  if (d >= 1.5) return "어제보다 셈";
  if (d <= -1.5) return "어제보다 잔잔";
  return "어제랑 비슷";
}

/** ① 어제 이맘때와 비교 (기록이 없으면 오늘 날씨 한 줄) */
function compareLine(key: number, yKey: number | null, hot: boolean, tone: Tone, seed: number, at: string | null): string {
  if (yKey === null) {
    return {
      freezing: "하루 종일 영하권이라 손끝이 시려요.",
      cold: "공기가 꽤 차가운 날이에요.",
      cool: "햇빛은 괜찮아도 그늘은 쌀쌀해요.",
      mild: "춥지도 덥지도 않은 딱 좋은 날씨예요.",
      warm: "낮에는 살짝 덥게 느껴질 수 있어요.",
      hot: "가만히 있어도 땀이 나는 날씨예요.",
    }[tone];
  }
  const d = key - yKey;
  const was = `어제 ${at ?? "이맘때"}엔 체감 ${yKey}°C였는데`;
  if (Math.abs(d) <= 1) return pick([`${was} 오늘도 비슷해서 어제 입은 정도면 충분해요.`, "어제랑 거의 같아서 어제 입은 옷 그대로 괜찮아요."], seed, 1);
  if (hot) {
    return d > 0
      ? `${was} 오늘은 ${key}°C라 ${d >= 4 ? "확" : "조금"} 더 후덥지근해요.`
      : `${was} 오늘은 ${key}°C라 한결 덜 더워요.`;
  }
  if (d < 0) return `${was} 오늘은 ${key}°C로 ${-d >= 4 ? "확 떨어져서 훨씬 춥게" : "조금 더 춥게"} 느껴질 거예요.`;
  return `${was} 오늘은 ${key}°C로 ${d >= 4 ? "한결" : "조금"} 누그러졌어요.`;
}

/** ② 비·눈 소식이 없을 때 하늘과 바람 */
function skyLine(c: Condition, wind: number, seed: number): string {
  const sky =
    c === "clear" ? pick(["하늘은 맑고", "햇살이 좋고"], seed, 2) : c === "partly" ? "구름이 조금 끼고" : "하루 종일 흐리고";
  if (wind >= WIND_STRONG) return `${sky} 바람이 세서 숫자보다 더 춥게 느껴져요.`;
  if (wind >= 4) return `${sky} 바람이 조금 불어요.`;
  return `${sky} 바람도 잔잔해요.`;
}

function adviceOf(fMin: number, fMax: number) {
  if (fMin <= -5) return "단단히 껴입고 나가세요.";
  if (fMin <= 0) return "영하라서 따뜻하게 입고 나가세요.";
  if (fMin <= 8) return "아직 쌀쌀하니 겉옷 꼭 챙기세요.";
  if (fMin <= 16) return "가벼운 겉옷 하나 있으면 좋아요.";
  if (fMax <= 26) return "가볍게 입고 나가기 좋은 날이에요.";
  return "최대한 시원하게 입으세요.";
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
