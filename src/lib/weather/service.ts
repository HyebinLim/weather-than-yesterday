/**
 * 오늘/어제 시간별 날씨를 daily_weather_cache 우선으로 가져온다.
 *  - 오늘: 캐시가 3시간 이내면 재사용, 아니면 단기예보 호출 후 upsert
 *  - 어제: 어제 저장해 둔 캐시(어제의 단기예보) → 없으면 ASOS 어제 관측값 → 그래도 없으면 null
 *  매일 앱을 열면 오늘 캐시가 쌓이고, 다음 날 그대로 '어제 동시간대' 비교 데이터가 된다.
 */
import type { HourlyWeather } from "@/lib/types";
import { kstDate, kstYmd } from "@/lib/time";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { fetchAsosHourly, fetchTodayHourly } from "./kma";
import { latLonToGrid, regionCode } from "./grid";
import { nearestStation } from "./stations";

const TODAY_TTL_MS = 3 * 60 * 60 * 1000;

interface CacheRow {
  hourly_json: HourlyWeather;
  source: string;
  updated_at: string;
}

async function readCache(date: string, region: string): Promise<CacheRow | null> {
  const db = supabaseAdmin();
  if (!db) return null;
  const { data } = await db
    .from("daily_weather_cache")
    .select("hourly_json, source, updated_at")
    .eq("date", date)
    .eq("region_code", region)
    .maybeSingle();
  return (data as CacheRow | null) ?? null;
}

async function writeCache(date: string, region: string, hourly: HourlyWeather, source: string) {
  const db = supabaseAdmin();
  if (!db || Object.keys(hourly).length === 0) return;
  const { error } = await db
    .from("daily_weather_cache")
    .upsert({ date, region_code: region, hourly_json: hourly, source, updated_at: new Date().toISOString() });
  if (error) console.warn("[weather cache] upsert 실패:", error.message);
}

export interface DayWeather {
  hourly: HourlyWeather;
  source: "vilage_fcst" | "asos" | "cache";
}

export async function getTodayWeather(lat: number, lon: number, now = new Date()): Promise<DayWeather> {
  const { nx, ny } = latLonToGrid(lat, lon);
  const region = regionCode(nx, ny);
  const date = kstDate(now);

  const cached = await readCache(date, region);
  if (cached && now.getTime() - new Date(cached.updated_at).getTime() < TODAY_TTL_MS) {
    return { hourly: cached.hourly_json, source: "cache" };
  }
  try {
    const hourly = await fetchTodayHourly(nx, ny, now);
    // 이미 지나간 시각은 기존 캐시 값을 유지(그날 실제로 봤던 예보를 '어제 데이터'로 남기기 위해 병합)
    const merged = { ...(cached?.hourly_json ?? {}), ...hourly };
    await writeCache(date, region, merged, "vilage_fcst");
    return { hourly: merged, source: "vilage_fcst" };
  } catch (e) {
    if (cached) return { hourly: cached.hourly_json, source: "cache" }; // 만료됐어도 API 장애 시 사용
    throw e;
  }
}

export async function getYesterdayWeather(lat: number, lon: number, now = new Date()): Promise<DayWeather | null> {
  const { nx, ny } = latLonToGrid(lat, lon);
  const region = regionCode(nx, ny);
  const date = kstDate(now, -1);

  const cached = await readCache(date, region);
  if (cached) return { hourly: cached.hourly_json, source: "cache" };

  try {
    const stn = nearestStation(lat, lon);
    const hourly = await fetchAsosHourly(stn.id, kstYmd(now, -1));
    if (Object.keys(hourly).length === 0) return null;
    // 일부 시각만 집계된 상태면 캐시하지 않고 다음 요청에서 다시 받는다
    if (Object.keys(hourly).length >= 24) await writeCache(date, region, hourly, "asos");
    return { hourly, source: "asos" };
  } catch (e) {
    console.warn("[weather] 어제 ASOS 조회 실패:", (e as Error).message);
    return null;
  }
}
