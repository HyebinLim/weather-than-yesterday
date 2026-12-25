/** 서버 시간대와 무관하게 한국 표준시(KST, UTC+9) 기준으로 날짜/시각을 다룬다. */
const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

export interface KstParts {
  year: number;
  month: number; // 1-12
  day: number;
  hour: number;
  minute: number;
}

export function kstParts(now: Date = new Date()): KstParts {
  const k = new Date(now.getTime() + KST_OFFSET_MS);
  return {
    year: k.getUTCFullYear(),
    month: k.getUTCMonth() + 1,
    day: k.getUTCDate(),
    hour: k.getUTCHours(),
    minute: k.getUTCMinutes(),
  };
}

const pad = (n: number) => String(n).padStart(2, "0");

/** "YYYY-MM-DD" (KST) — DB date 컬럼용 */
export function kstDate(now: Date = new Date(), dayOffset = 0): string {
  const p = kstParts(new Date(now.getTime() + dayOffset * 86_400_000));
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

/** "YYYYMMDD" (KST) — 기상청 API용 */
export function kstYmd(now: Date = new Date(), dayOffset = 0): string {
  return kstDate(now, dayOffset).replaceAll("-", "");
}

export function hourKey(h: number): string {
  return pad(h);
}

/** "07:30-08:30" → 분 단위 [start, end] */
export function parseWindow(win: string): { start: number; end: number } {
  const m = /^(\d{2}):(\d{2})-(\d{2}):(\d{2})$/.exec(win);
  if (!m) throw new Error(`잘못된 시간대 형식: ${win}`);
  const start = Number(m[1]) * 60 + Number(m[2]);
  let end = Number(m[3]) * 60 + Number(m[4]);
  if (end < start) end = 23 * 60 + 59; // 자정을 넘기면 당일 23시까지만
  return { start, end };
}

/**
 * 외출 시간대에 걸치는 정시(예보 시각) 목록.
 * 07:30-08:30 → [7, 8], 18:00-18:30 → [18]
 */
export function windowHours(win: string): number[] {
  const { start, end } = parseWindow(win);
  const hours: number[] = [];
  for (let h = Math.floor(start / 60); h <= Math.floor(end / 60); h++) hours.push(h);
  return hours;
}

export function isValidWindow(win: string): boolean {
  try {
    parseWindow(win);
    return true;
  } catch {
    return false;
  }
}

const hm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

/** 오늘 활동 시간대: 오전(설정한 외출 시간대) · 오후(12–18시) · 저녁·밤(18시 ~ 22시 또는 저녁 시간대 끝 중 늦은 쪽) */
export function activityWindows(morning: string, evening: string): { label: string; window: string }[] {
  const am = parseWindow(morning);
  const ev = parseWindow(evening);
  const nightEnd = Math.max(22 * 60 - 1, ev.end);
  const out = [{ label: "오전", window: morning }];
  const pmStart = Math.max(12 * 60, am.end + 1);
  if (pmStart < 18 * 60) out.push({ label: "오후", window: `${hm(pmStart)}-17:59` });
  out.push({ label: "밤", window: `${hm(Math.max(18 * 60, am.end + 1))}-${hm(Math.min(nightEnd, 23 * 60 + 59))}` });
  return out;
}
