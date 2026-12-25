/**
 * 초미세먼지(PM2.5) — 한국환경공단 에어코리아 대기오염정보 (서버 전용).
 *
 * 공공데이터포털에서 "한국환경공단_에어코리아_대기오염정보"를 활용신청하면
 * 기상청과 같은 일반 인증키로 동작한다 (AIRKOREA_SERVICE_KEY 가 따로 있으면 그걸 우선).
 * 신청 전이거나 실패하면 null — 앱은 미세먼지 없이 그대로 동작한다.
 *
 * 시도별 실시간 측정값(getCtprvnRltmMesureDnsty)에서 내 위치와 가장 가까운 시·도의
 * 측정소 값 중앙값을 쓴다 (측정소 좌표 API 없이 호출 1번).
 */
export type Pm25Grade = "good" | "normal" | "bad" | "very_bad";

export interface AirQuality {
  pm25: number;
  grade: Pm25Grade;
  sido: string;
  dataTime: string | null;
}

/** 환경부 PM2.5 기준(㎍/㎥): 좋음 0–15, 보통 16–35, 나쁨 36–75, 매우나쁨 76~ */
export function pm25Grade(v: number): Pm25Grade {
  if (v <= 15) return "good";
  if (v <= 35) return "normal";
  if (v <= 75) return "bad";
  return "very_bad";
}

export const PM25_LABEL: Record<Pm25Grade, string> = { good: "좋음", normal: "보통", bad: "나쁨", very_bad: "매우 나쁨" };
export const isDusty = (a: AirQuality | null | undefined) => !!a && (a.grade === "bad" || a.grade === "very_bad");

// 시·도 대표 좌표 (에어코리아 sidoName)
const SIDO: [string, number, number][] = [
  ["서울", 37.5665, 126.978],
  ["부산", 35.1796, 129.0756],
  ["대구", 35.8714, 128.6014],
  ["인천", 37.4563, 126.7052],
  ["광주", 35.1595, 126.8526],
  ["대전", 36.3504, 127.3845],
  ["울산", 35.5384, 129.3114],
  ["세종", 36.48, 127.289],
  ["경기", 37.4138, 127.5183],
  ["강원", 37.8228, 128.1555],
  ["충북", 36.6357, 127.4917],
  ["충남", 36.5184, 126.8],
  ["전북", 35.7175, 127.153],
  ["전남", 34.8679, 126.991],
  ["경북", 36.4919, 128.8889],
  ["경남", 35.4606, 128.2132],
  ["제주", 33.4996, 126.5312],
];

export function nearestSido(lat: number, lon: number): string {
  let best = SIDO[0];
  let bestD = Infinity;
  for (const s of SIDO) {
    const d = (s[1] - lat) ** 2 + ((s[2] - lon) * Math.cos((lat * Math.PI) / 180)) ** 2;
    if (d < bestD) [best, bestD] = [s, d];
  }
  return best[0];
}

const BASE = process.env.AIRKOREA_API_BASE ?? "https://apis.data.go.kr/B552584/ArpltnInforInqireSvc";
const cache = new Map<string, { at: number; value: AirQuality | null }>();
const TTL = 20 * 60 * 1000;

export async function getAirQuality(lat: number, lon: number): Promise<AirQuality | null> {
  const key = process.env.AIRKOREA_SERVICE_KEY ?? process.env.KMA_SERVICE_KEY;
  if (!key) return null;
  const sido = nearestSido(lat, lon);
  const hit = cache.get(sido);
  if (hit && Date.now() - hit.at < TTL) return hit.value;

  let value: AirQuality | null = null;
  try {
    const qs = new URLSearchParams({ serviceKey: key, returnType: "json", numOfRows: "200", pageNo: "1", sidoName: sido, ver: "1.0" });
    const res = await fetch(`${BASE}/getCtprvnRltmMesureDnsty?${qs}`, { cache: "no-store", signal: AbortSignal.timeout(5_000) });
    if (res.ok) {
      const json = (await res.json()) as {
        response?: { body?: { items?: { pm25Value?: string; dataTime?: string }[] } };
      };
      const items = json.response?.body?.items ?? [];
      const vals = items.map((i) => Number(i.pm25Value)).filter((v) => Number.isFinite(v) && v >= 0).sort((a, b) => a - b);
      if (vals.length) {
        const pm25 = vals[Math.floor(vals.length / 2)];
        value = { pm25, grade: pm25Grade(pm25), sido, dataTime: items[0]?.dataTime ?? null };
      }
    }
  } catch {
    value = null; // 미신청·장애 → 미세먼지 없이 진행
  }
  // 실패도 잠깐 기억해서 매 요청마다 다시 두드리지 않는다
  cache.set(sido, { at: Date.now(), value });
  return value;
}
