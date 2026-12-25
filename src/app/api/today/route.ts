import { NextResponse, type NextRequest } from "next/server";
import type { Basis, TodayError, TodayResponse, TodayView, WindowCompare } from "@/lib/api-types";
import { loadCatalog } from "@/lib/recommend/catalog-db";
import { outfitOneLiner, recommendOutfit } from "@/lib/recommend/engine";
import { supabaseServer } from "@/lib/supabase/server";
import { kstDate, kstParts, parseWindow } from "@/lib/time";
import { SENSITIVITY_OFFSET, type UserProfile } from "@/lib/types";
import { getAirQuality } from "@/lib/weather/air";
import { DEFAULT_LOCATION, isInKorea, latLonToGrid } from "@/lib/weather/grid";
import { getTodayWeather, getYesterdayWeather } from "@/lib/weather/service";
import { buildNarrative } from "@/lib/weather/narrative";
import { summarizeWindow } from "@/lib/weather/summary";

const err = (body: TodayError, status: number) => NextResponse.json(body, { status });
const pick = (x: { id?: string; name?: string } | null | undefined) => (x?.id ? { id: x.id, name: x.name ?? x.id } : null);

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

  let todayW, yesterdayW, air;
  try {
    [todayW, yesterdayW, air] = await Promise.all([
      getTodayWeather(lat, lon, now),
      getYesterdayWeather(lat, lon, now),
      getAirQuality(lat, lon), // 실패하면 null (미세먼지 없이 진행)
    ]);
  } catch (e) {
    return err({ error: "weather_unavailable", message: (e as Error).message }, 502);
  }

  const personalOffset = SENSITIVITY_OFFSET[profile.cold_sensitivity] + profile.temp_offset;
  const windowDefs = [
    { label: "출근", window: profile.morning_window },
    { label: "퇴근", window: profile.evening_window },
  ];
  const compareAt = (label: string, window: string): WindowCompare => {
    const t = summarizeWindow(todayW.hourly, window);
    return {
      label,
      window,
      today: t,
      yesterday: yesterdayW ? summarizeWindow(yesterdayW.hourly, window) : null,
      personalFeels: t ? Math.round((t.feels + personalOffset) * 10) / 10 : null,
    };
  };
  const windows: WindowCompare[] = windowDefs.map(({ label, window }) => compareAt(label, window));

  const catalog = await loadCatalog(supabase);
  // 오늘 '오늘은 다른 걸로' 바꾼 옷 (0007 전이면 컬럼이 없어 에러 → 무시)
  const { data: swapRow } = await supabase
    .from("outfit_feedback_logs")
    .select("swaps")
    .eq("user_id", user.id)
    .eq("date", today)
    .maybeSingle<{ swaps: Record<string, string> | null }>();
  const kp = kstParts(now);
  const pad = (n: number) => String(n).padStart(2, "0");
  const nowCmp = compareAt("지금", `${pad(kp.hour)}:00-${pad(kp.hour)}:59`);
  // 세부 피드백(comfort): DB 값, 0008 전이면 기기에 저장된 값(?comfort=e,i)으로 대신
  const qComfort = req.nextUrl.searchParams.get("comfort")?.split(",").map(Number);
  const engineProfile = {
    ...profile,
    comfort:
      profile.comfort ??
      (qComfort && qComfort.every(Number.isFinite) ? { extremities: qComfort[0], indoor_hot: qComfort[1] ?? 0 } : null),
  };
  const engineOpts = { catalog, seed: today, picks: swapRow?.swaps ?? undefined, air };

  // 기준 시간 3가지: 첫 외출(기본, 출근~퇴근 전체로 코디) / 귀가 / 지금 — 탭 전환이 즉시 되도록 한 번에 계산
  const viewDefs: { basis: Basis; label: string; time: string; primary: WindowCompare; recWindows: WindowCompare[] }[] = [
    { basis: "morning", label: "첫 외출", time: profile.morning_window.split("-")[0], primary: windows[0], recWindows: windows },
    { basis: "evening", label: "귀가", time: profile.evening_window.split("-")[0], primary: windows[1], recWindows: [windows[1]] },
    { basis: "now", label: "지금", time: `${pad(kp.hour)}:${pad(kp.minute)}`, primary: nowCmp, recWindows: [nowCmp] },
  ];
  const recs = viewDefs.map((v) => recommendOutfit(v.recWindows.map((w) => w.today), engineProfile, engineOpts));
  const dayGap = recs[0]?.gap ?? 0; // 첫 외출~귀가 체감 차 (일교차 배지는 탭과 상관없이)
  const views = Object.fromEntries(
    viewDefs.map((v, i): [Basis, TodayView] => [
      v.basis,
      {
        basis: v.basis,
        label: v.label,
        time: v.time,
        narrative: buildNarrative([v.primary.today], [v.primary.yesterday], today, {
          hourly: todayW.hourly,
          nowHour: kp.hour,
          timeLabel: v.time,
          air,
          dayGap,
        }),
        recommendation: recs[i],
      },
    ]),
  ) as Record<Basis, TodayView>;
  const recommendation = views.morning.recommendation;
  const eveningOver = kp.hour * 60 + kp.minute >= parseWindow(profile.evening_window).end;

  // 오늘 추천을 로그로 남김 (내일 아침 피드백 대상). 피드백 컬럼은 건드리지 않는다.
  if (recommendation) {
    await supabase.from("outfit_feedback_logs").upsert(
      {
        user_id: user.id,
        date: today,
        effective_temp: recommendation.effectiveTemp,
        // 대안 목록은 화면용이라 로그엔 남기지 않는다
        recommended_outfit: { ...recommendation, alternatives: undefined },
      },
      // 퇴근 뒤엔 아침에 본 추천을 덮어쓰지 않는다 (피드백 대상이 바뀌지 않게)
      { onConflict: "user_id,date", ignoreDuplicates: eveningOver },
    );
  }

  // 피드백 대상: 퇴근 시간대가 끝났으면 오늘 것, 아니면 어제 것 (답하지 않은 것만)
  const { data: logs } = await supabase
    .from("outfit_feedback_logs")
    .select("date, effective_temp, recommended_outfit, feedback")
    .eq("user_id", user.id)
    .in("date", [today, yesterdayDate]);
  const todayLog = logs?.find((l) => l.date === today && !l.feedback);
  const yLog = logs?.find((l) => l.date === yesterdayDate && !l.feedback);
  const fbLog = (eveningOver && todayLog) || yLog || null;
  const { count: learnedDays } = await supabase
    .from("outfit_feedback_logs")
    .select("date", { count: "exact", head: true })
    .eq("user_id", user.id)
    .not("feedback", "is", null);

  const { nx, ny } = latLonToGrid(lat, lon);
  const body: TodayResponse = {
    date: today,
    location: { lat, lon, nx, ny, usedDefault },
    narrative: views.morning.narrative,
    windows,
    recommendation,
    views,
    air: air ?? null,
    // 하단 1탭 피드백: 위 피드백 카드가 없을 때 오늘 추천에 바로 (첫날·게스트도 루프를 체감)
    quickFeedback: !fbLog && todayLog ? { date: today, when: "today" } : null,
    pendingFeedback: fbLog
      ? {
          date: fbLog.date,
          when: fbLog.date === today ? "today" : "yesterday",
          effectiveTemp: fbLog.effective_temp,
          outfit: outfitOneLiner(fbLog.recommended_outfit),
          rec: {
            outer: pick(fbLog.recommended_outfit?.outer),
            top: pick(fbLog.recommended_outfit?.top),
            bottom: pick(fbLog.recommended_outfit?.bottom),
            shoes: pick(fbLog.recommended_outfit?.shoes),
            legwear: pick(fbLog.recommended_outfit?.legwear),
          },
        }
      : null,
    profile: {
      cold_sensitivity: profile.cold_sensitivity,
      temp_offset: profile.temp_offset,
      item_stats: profile.item_stats ?? {},
      skirt_ok: !!profile.skirt_ok,
      excluded_items: profile.excluded_items ?? [],
    },
    learnedDays: learnedDays ?? 0,
    sources: { today: todayW.source, yesterday: yesterdayW?.source ?? null },
  };
  return NextResponse.json(body, { headers: { "Cache-Control": "private, no-store" } });
}
