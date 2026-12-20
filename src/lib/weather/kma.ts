/**
 * 기상청 공공데이터 OpenAPI 연동 유틸 (서버 전용: 인증키는 KMA_SERVICE_KEY 환경변수)
 *  - 단기예보 조회서비스  getVilageFcst  : 오늘 시간별 예보
 *  - ASOS 시간자료 조회서비스 getWthrDataList : 어제 시간별 관측값 (캐시가 없을 때)
 */
import type { HourWeather, HourlyWeather } from "@/lib/types";
import { kstParts, kstYmd } from "@/lib/time";

// KMA_API_BASE는 로컬 테스트용 목 서버를 가리킬 때만 설정
const KMA_BASE = process.env.KMA_API_BASE ?? "https://apis.data.go.kr/1360000";
const VILAGE_URL = `${KMA_BASE}/VilageFcstInfoService_2.0/getVilageFcst`;
const ASOS_HOURLY_URL = `${KMA_BASE}/AsosHourlyInfoService/getWthrDataList`;

export class KmaError extends Error {
  constructor(
    message: string,
    public code?: string,
  ) {
    super(message);
    this.name = "KmaError";
  }
}

function serviceKey(): string {
  const key = process.env.KMA_SERVICE_KEY;
  if (!key) throw new KmaError("KMA_SERVICE_KEY 환경변수가 없습니다.");
  return key;
}

async function callKma<T>(url: string, params: Record<string, string>): Promise<T[]> {
  const qs = new URLSearchParams({ serviceKey: serviceKey(), dataType: "JSON", pageNo: "1", ...params });
  const res = await fetch(`${url}?${qs}`, { cache: "no-store", signal: AbortSignal.timeout(10_000) });
  const text = await res.text();
  if (!res.ok) throw new KmaError(`기상청 API HTTP ${res.status}`);

  let json: KmaResponse<T>;
  try {
    json = JSON.parse(text);
  } catch {
    // 인증키 오류 등은 XML(OpenAPI_ServiceResponse)로 내려온다
    const reason = /<returnAuthMsg>([^<]+)<\/returnAuthMsg>/.exec(text)?.[1] ?? text.slice(0, 120);
    throw new KmaError(`기상청 API 응답 파싱 실패: ${reason}`);
  }
  const { resultCode, resultMsg } = json.response?.header ?? {};
  if (resultCode === "03") return []; // NO_DATA
  if (resultCode !== "00") throw new KmaError(`기상청 API 오류 ${resultCode}: ${resultMsg}`, resultCode);
  const items = json.response.body?.items;
  const item = items ? items.item : undefined;
  return Array.isArray(item) ? item : item ? [item] : [];
}

interface KmaResponse<T> {
  response: {
    header: { resultCode: string; resultMsg: string };
    body?: { items?: { item?: T[] | T } | "" };
  };
}

// ─────────────────────────────────────────────────────────────
// 단기예보
// ─────────────────────────────────────────────────────────────
export interface VilageItem {
  baseDate: string;
  baseTime: string;
  category: string;
  fcstDate: string;
  fcstTime: string; // "0700"
  fcstValue: string;
  nx: number;
  ny: number;
}

/** 발표시각(02,05,08,11,14,17,20,23시)과 API 제공 시각(발표 +10분)을 고려해 가장 최근 발표를 고른다. */
export function latestBase(now: Date = new Date()): { baseDate: string; baseTime: string } {
  const p = kstParts(now);
  const mins = p.hour * 60 + p.minute;
  const bases = [2, 5, 8, 11, 14, 17, 20, 23];
  for (let i = bases.length - 1; i >= 0; i--) {
    if (mins >= bases[i] * 60 + 10) {
      return { baseDate: kstYmd(now), baseTime: `${String(bases[i]).padStart(2, "0")}00` };
    }
  }
  return { baseDate: kstYmd(now, -1), baseTime: "2300" };
}

/** "강수없음" / "1mm 미만" / "1.0mm" / "30.0~50.0mm" / "50.0mm 이상" → mm */
export function parseAmount(value: string): number {
  const v = value.trim();
  if (!v || v === "강수없음" || v === "적설없음" || v === "-" || v === "0") return 0;
  if (v.includes("미만")) {
    const n = parseFloat(v);
    return Number.isFinite(n) ? n / 2 : 0.5;
  }
  const n = parseFloat(v); // 범위·이상 표기는 하한값 사용
  return Number.isFinite(n) ? n : 0;
}

const emptyHour = (): HourWeather => ({
  tmp: NaN,
  wsd: 0,
  pty: 0,
  pop: 0,
  pcp: 0,
  sno: 0,
  reh: null,
  sky: null,
});

/** 단기예보 item 목록에서 특정 날짜(YYYYMMDD)의 시간별 데이터만 추린다. */
export function vilageItemsToHourly(items: VilageItem[], ymd: string): HourlyWeather {
  const hourly: HourlyWeather = {};
  for (const it of items) {
    if (it.fcstDate !== ymd) continue;
    const key = it.fcstTime.slice(0, 2);
    const h = (hourly[key] ??= emptyHour());
    const num = Number(it.fcstValue);
    switch (it.category) {
      case "TMP": h.tmp = num; break;
      case "WSD": h.wsd = num; break;
      case "PTY": h.pty = num; break;
      case "POP": h.pop = num; break;
      case "REH": h.reh = num; break;
      case "SKY": h.sky = num; break;
      case "PCP": h.pcp = parseAmount(it.fcstValue); break;
      case "SNO": h.sno = parseAmount(it.fcstValue); break;
    }
  }
  for (const k of Object.keys(hourly)) if (!Number.isFinite(hourly[k].tmp)) delete hourly[k];
  return hourly;
}

async function fetchVilage(baseDate: string, baseTime: string, nx: number, ny: number) {
  return callKma<VilageItem>(VILAGE_URL, {
    numOfRows: "1500",
    base_date: baseDate,
    base_time: baseTime,
    nx: String(nx),
    ny: String(ny),
  });
}

/**
 * 오늘 00~23시 전체 시간별 예보.
 * 최근 발표만으로는 이미 지난 시각(예: 저녁에 본 오전 시간대)이 빠지므로
 * 전날 23시 발표(오늘 00시부터 포함)를 바탕에 깔고 최신 발표로 덮어쓴다.
 */
export async function fetchTodayHourly(nx: number, ny: number, now: Date = new Date()): Promise<HourlyWeather> {
  const today = kstYmd(now);
  const yesterday = kstYmd(now, -1);
  const latest = latestBase(now);

  const isSame = latest.baseDate === yesterday && latest.baseTime === "2300";
  const [baseItems, latestItems] = await Promise.all([
    fetchVilage(yesterday, "2300", nx, ny),
    isSame ? Promise.resolve([]) : fetchVilage(latest.baseDate, latest.baseTime, nx, ny).catch(() => []),
  ]);
  return { ...vilageItemsToHourly(baseItems, today), ...vilageItemsToHourly(latestItems, today) };
}

// ─────────────────────────────────────────────────────────────
// ASOS 시간자료 (어제 관측값)
// ─────────────────────────────────────────────────────────────
export interface AsosItem {
  tm: string; // "2026-12-19 08:00"
  ta: string; // 기온
  ws: string; // 풍속 m/s
  hm: string; // 습도
  rn: string; // 강수량 mm
  dsnw?: string; // 신적설 cm
}

export function asosItemsToHourly(items: AsosItem[]): HourlyWeather {
  const hourly: HourlyWeather = {};
  for (const it of items) {
    const key = it.tm.slice(11, 13);
    const tmp = parseFloat(it.ta);
    if (!key || !Number.isFinite(tmp)) continue;
    const rn = parseFloat(it.rn) || 0;
    const sno = parseFloat(it.dsnw ?? "") || 0;
    hourly[key] = {
      tmp,
      wsd: parseFloat(it.ws) || 0,
      pty: rn > 0 || sno > 0 ? (sno > 0 || tmp <= 0 ? 3 : 1) : 0,
      pop: rn > 0 ? 100 : 0,
      pcp: rn,
      sno,
      reh: Number.isFinite(parseFloat(it.hm)) ? parseFloat(it.hm) : null,
      sky: null,
    };
  }
  return hourly;
}

/** ASOS 시간자료는 '전날'까지만 제공된다. ymd = YYYYMMDD */
export async function fetchAsosHourly(stnId: number, ymd: string): Promise<HourlyWeather> {
  const items = await callKma<AsosItem>(ASOS_HOURLY_URL, {
    numOfRows: "24",
    dataCd: "ASOS",
    dateCd: "HR",
    startDt: ymd,
    startHh: "00",
    endDt: ymd,
    endHh: "23",
    stnIds: String(stnId),
  });
  return asosItemsToHourly(items);
}
