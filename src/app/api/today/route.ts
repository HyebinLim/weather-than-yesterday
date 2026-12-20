import { NextResponse, type NextRequest } from "next/server";
import type { TodayError, TodayResponse, WindowCompare } from "@/lib/api-types";
import { outfitOneLiner, recommendOutfit } from "@/lib/recommend/engine";
import { supabaseServer } from "@/lib/supabase/server";
import { kstDate, kstParts } from "@/lib/time";
import { SENSITIVITY_OFFSET, type UserProfile } from "@/lib/types";
import { DEFAULT_LOCATION, isInKorea, latLonToGrid } from "@/lib/weather/grid";
import { getTodayWeather, getYesterdayWeather } from "@/lib/weather/service";
import { buildNarrative } from "@/lib/weather/narrative";
import { summarizeWindow } from "@/lib/weather/summary";

const err = (body: TodayError, status: number) => NextResponse.json(body, { status });

/** GET /api/today?lat=37.5&lon=127.0 — 오늘 비교 브리핑 + 개인화 코디 */
export async function GET(req: NextRequest) {
  const supabase = await supabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return err({ error: "unauthorized" }, 401);

  const { data: profile } = await supabase
    .from("user_profiles")
    .select("*")
    .eq("id", user.id)
    .maybeSingle<UserProfile>();
  if (!profile?.onboarded_at) return err({ error: "needs_onboarding" }, 409);

  // 위치: 쿼리(브라우저 위치) → 프로필에 저장된 위치 → 서울
  const qLat = Number(req.nextUrl.searchParams.get("lat"));
  const qLon = Number(req.nextUrl.searchParams.get("lon"));
  const hasQuery = req.nextUrl.searchParams.has("lat") && Number.isFinite(qLat) && Number.isFinite(qLon);
  if (hasQuery && !isInKorea(qLat, qLon)) {
    return err({ error: "bad_request", message: "국내 위치만 지원해요." }, 400);
  }
  let lat = DEFAULT_LOCATION.lat;
  let lon = DEFAULT_LOCATION.lon;
  let usedDefault = true;
  if (hasQuery) {
    [lat, lon, usedDefault] = [Number(qLat.toFixed(3)), Number(qLon.toFixed(3)), false];
    if (profile.lat !== lat || profile.lon !== lon) {
      await supabase.from("user_profiles").update({ lat, lon }).eq("id", user.id);
    }
  } else if (profile.lat != null && profile.lon != null) {
    [lat, lon, usedDefault] = [profile.lat, profile.lon, false];
  }

  const now = new Date();
  const today = kstDate(now);
  const yesterdayDate = kstDate(now, -1);

  let todayW, yesterdayW;
  try {
    [todayW, yesterdayW] = await Promise.all([getTodayWeather(lat, lon, now), getYesterdayWeather(lat, lon, now)]);
  } catch (e) {
    return err({ error: "weather_unavailable", message: (e as Error).message }, 502);
  }

  const personalOffset = SENSITIVITY_OFFSET[profile.cold_sensitivity] + profile.temp_offset;
  const windowDefs = [
    { label: "출근", window: profile.morning_window },
    { label: "퇴근", window: profile.evening_window },
  ];
  const windows: WindowCompare[] = windowDefs.map(({ label, window }) => {
    const t = summarizeWindow(todayW.hourly, window);
    return {
      label,
      window,
      today: t,
      yesterday: yesterdayW ? summarizeWindow(yesterdayW.hourly, window) : null,
      personalFeels: t ? Math.round((t.feels + personalOffset) * 10) / 10 : null,
    };
  });

  const recommendation = recommendOutfit(
    windows.map((w) => w.today),
    profile,
  );

  // 오늘 추천을 로그로 남김 (내일 아침 피드백 대상). 피드백 컬럼은 건드리지 않는다.
  if (recommendation) {
    await supabase.from("outfit_feedback_logs").upsert(
      {
        user_id: user.id,
        date: today,
        effective_temp: recommendation.effectiveTemp,
        recommended_outfit: recommendation,
      },
      { onConflict: "user_id,date" },
    );
  }

  const { data: yLog } = await supabase
    .from("outfit_feedback_logs")
    .select("date, effective_temp, recommended_outfit, feedback")
    .eq("user_id", user.id)
    .eq("date", yesterdayDate)
    .maybeSingle();

  const { nx, ny } = latLonToGrid(lat, lon);
  const body: TodayResponse = {
    date: today,
    location: { lat, lon, nx, ny, usedDefault },
    narrative: buildNarrative(
      windows.map((w) => w.today),
      windows.map((w) => w.yesterday),
      today,
      { hourly: todayW.hourly, nowHour: kstParts(now).hour },
    ),
    windows,
    recommendation,
    pendingFeedback:
      yLog && !yLog.feedback
        ? { date: yLog.date, effectiveTemp: yLog.effective_temp, outfit: outfitOneLiner(yLog.recommended_outfit) }
        : null,
    profile: { cold_sensitivity: profile.cold_sensitivity, temp_offset: profile.temp_offset },
    sources: { today: todayW.source, yesterday: yesterdayW?.source ?? null },
  };
  return NextResponse.json(body, { headers: { "Cache-Control": "private, no-store" } });
}
