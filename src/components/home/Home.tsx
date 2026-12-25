"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import type { TodayError, TodayResponse } from "@/lib/api-types";
import { supabaseBrowser } from "@/lib/supabase/client";
import type { Feedback } from "@/lib/types";
import { BriefingCard } from "./BriefingCard";
import { FeedbackCard, type Worn } from "./FeedbackCard";
import { OutfitCard } from "./OutfitCard";
import { QuickFeedbackBar } from "./QuickFeedbackBar";
import { SpeakButton } from "./SpeakButton";
import { bumpLocalComfort, comfortQuery, readLocalComfort, type FeedbackDetail } from "@/lib/comfort-local";
import type { RecItem, SwapSlot } from "@/lib/recommend/engine";

type Coords = { lat: number; lon: number } | null;

function getCoords(): Promise<Coords> {
  return new Promise((resolve) => {
    if (!("geolocation" in navigator)) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lon: p.coords.longitude }),
      () => resolve(null), // 거부/실패 → 프로필 저장 위치 또는 서울
      { timeout: 6000, maximumAge: 30 * 60 * 1000, enableHighAccuracy: false },
    );
  });
}

export function Home() {
  const router = useRouter();
  const [data, setData] = useState<TodayResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [coords, setCoords] = useState<Coords | undefined>(undefined);
  const [toast, setToast] = useState<string | null>(null);

  const load = useCallback(
    async (c: Coords) => {
      const params = [c ? `lat=${c.lat}&lon=${c.lon}` : "", comfortQuery()].filter(Boolean).join("&");
      const qs = params ? `?${params}` : "";
      const res = await fetch(`/api/today${qs}`, { cache: "no-store" });
      if (res.status === 401) return router.replace("/login");
      if (res.status === 409) return router.replace("/onboarding");
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as Partial<TodayError>;
        setError(body.message ?? "날씨를 불러오지 못했어요.");
        return;
      }
      setError(null);
      setData(await res.json());
    },
    [router],
  );

  useEffect(() => {
    getCoords().then((c) => {
      setCoords(c);
      load(c);
    });
  }, [load]);

  const reload = () => load(coords ?? null);

  function flash(msg: string) {
    setToast(msg);
    setTimeout(() => setToast(null), 2500);
  }

  async function excludeItem(itemId: string, name: string) {
    // 낙관적 업데이트: 화면에서 먼저 빼고, 서버에 반영 후 재추천
    setData((d) => (d ? mapRecs(d, (r) => hideItem(r, itemId)) : d));
    const { error } = await supabaseBrowser().rpc("exclude_item", { p_item_id: itemId });
    if (error) flash("저장하지 못했어요. 다시 시도해 주세요.");
    else flash(`'${name}'은(는) 앞으로 추천하지 않을게요`);
    await reload();
  }

  /** 오늘만 다른 옷으로 바꾸기: 화면에서 먼저 바꾸고, 저장 후 다시 추천(스타킹 등 연결된 칸도 맞춰짐) */
  async function swapItem(slot: SwapSlot, from: RecItem, to: RecItem) {
    if (!data) return;
    setData((d) => (d ? mapRecs(d, (r) => (r ? { ...r, [slot]: { ...to, reason: "오늘 직접 고른 옷" } } : r)) : d));
    const { error } = await supabaseBrowser().rpc("swap_item", { p_date: data.date, p_slot: slot, p_from: from.id, p_to: to.id });
    if (error) flash("저장하지 못했어요. 새 SQL(0007)을 실행했는지 확인해 주세요.");
    else flash(`오늘은 ${to.name}${ro(to.name)} 바꿨어요. 자주 바꾸는 옷은 덜 추천할게요`);
    await reload();
  }

  /** 오늘만: 챙김 ✓ / 추가 / 빼기 / 되돌리기 */
  async function setTodayItem(id: string, state: "add" | "remove" | "clear", name: string) {
    if (!data) return;
    const { error } = await supabaseBrowser().rpc("set_today_item", { p_date: data.date, p_item: id, p_state: state });
    if (error) {
      return flash(
        /set_today_item|function/i.test(error.message)
          ? "Supabase에서 upgrade_latest.sql(0009)을 실행하면 쓸 수 있어요"
          : "저장하지 못했어요.",
      );
    }
    flash(
      state === "add"
        ? `✓ ${name} 챙김 — 피드백 때 함께 배울게요`
        : state === "remove"
          ? `오늘은 ${name}${ro(name)} 뺐어요`
          : `${name} 표시를 지웠어요`,
    );
    await reload();
  }

  async function sendFeedback(date: string, fb: Feedback, worn: Worn, detail?: FeedbackDetail) {
    const before = data?.profile.temp_offset ?? 0;
    // 추천대로 입었으면 바꾼 옷 없이 호출 (예전 마이그레이션에서도 동작)
    const changed = Object.keys(worn).length > 0;
    const args: Record<string, unknown> = { p_date: date, p_feedback: fb };
    if (changed) args.p_worn = worn;
    const sb = supabaseBrowser();
    let res = await sb.rpc("submit_outfit_feedback", detail ? { ...args, p_detail: detail } : args);
    if (res.error && detail) {
      // 0008 SQL 전: 세부 태그는 기기에 저장하고, 손발·실내만이면 전체 보정을 건드리지 않게 '딱 맞았어'로 기록
      const local = detail === "extremities" || detail === "indoor";
      res = await sb.rpc("submit_outfit_feedback", local ? { ...args, p_feedback: "ok" } : args);
      if (!res.error) bumpLocalComfort(fb, detail);
    } else if (!res.error && !detail && readLocalComfort()) bumpLocalComfort(fb);
    const { data: after, error } = res;
    if (error) return flash("저장하지 못했어요.");
    const delta = typeof after === "number" ? after - before : 0;
    flash(
      detail === "extremities"
        ? "아우터는 그대로, 장갑·목도리를 더 일찍 챙겨 드릴게요"
        : detail === "indoor"
          ? "겉옷은 그대로, 안에 입는 옷을 더 얇게 골라 드릴게요"
          : delta < 0
        ? "다음부터 1°C 더 따뜻하게 입혀 드릴게요"
        : delta > 0
          ? "다음부터 1°C 더 가볍게 입혀 드릴게요"
          : fb === "ok"
            ? "좋아요! 지금 기준을 유지할게요"
            : changed
              ? "입은 옷을 생각하면 자연스러운 결과라 기준은 그대로 둘게요"
              : "보정값이 이미 끝까지 와 있어요. 설정에서 성향을 바꿔 보세요",
    );
    await reload();
  }

  return (
    <main className="space-y-3">
      <header className="flex items-center justify-between pt-1">
        <div>
          <h1 className="text-lg font-bold tracking-tight">뭐입지</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {data ? formatDate(data.date) : "\u00a0"}
            {data?.location.usedDefault && " · 위치 권한이 없어 서울 기준"}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {data?.narrative && <SpeakButton narrative={data.narrative} rec={data.recommendation} />}
          <Link href="/settings" className="grid size-10 place-items-center rounded-full bg-white dark:bg-slate-900 shadow-sm" aria-label="설정">
            ⚙️
          </Link>
        </div>
      </header>

      {error && (
        <div className="rounded-3xl bg-rose-50 dark:bg-rose-500/10 p-4 text-sm text-rose-700 dark:text-rose-300">
          {error}
          <button onClick={reload} className="ml-2 font-semibold underline">
            다시 시도
          </button>
        </div>
      )}

      {!data && !error && <Skeleton />}

      {data && (
        <>
          <BriefingCard narrative={data.narrative} />
          {data.recommendation ? (
            <OutfitCard
              rec={data.recommendation}
              profile={data.profile}
              learnedDays={data.learnedDays}
              showProgress={!data.quickFeedback}
              onExclude={excludeItem}
              onSwap={swapItem}
              onToday={setTodayItem}
            />
          ) : (
            <div className="rounded-3xl bg-white dark:bg-slate-900 p-5 text-sm text-slate-500 dark:text-slate-400 shadow-sm">
              외출 시간대의 예보가 아직 없어요. 설정에서 시간대를 확인해 주세요.
            </div>
          )}
          {/* 결론 → 특이사항 → 코디를 먼저 보고, 피드백은 그 아래에서 */}
          {data.pendingFeedback && (
            <FeedbackCard
              key={data.pendingFeedback.date}
              pending={data.pendingFeedback}
              itemStats={data.profile.item_stats}
              skirtOk={data.profile.skirt_ok}
              onSubmit={sendFeedback}
            />
          )}
          {data.quickFeedback && (
            <QuickFeedbackBar
              when={data.quickFeedback.when}
              learnedDays={data.learnedDays}
              onSubmit={(fb, detail) => sendFeedback(data.quickFeedback!.date, fb, {}, detail)}
            />
          )}
        </>
      )}

      {toast && (
        <div className="fixed inset-x-0 bottom-6 z-50 mx-auto w-fit max-w-[90vw] rounded-full bg-slate-900/90 px-4 py-2.5 text-sm text-white shadow-lg">
          {toast}
        </div>
      )}
    </main>
  );
}

/** 낙관적 업데이트 */
function mapRecs(d: TodayResponse, f: (r: TodayResponse["recommendation"]) => TodayResponse["recommendation"]): TodayResponse {
  return { ...d, recommendation: f(d.recommendation) };
}

/** 받침에 맞는 조사 '로/으로' (받침 없거나 ㄹ이면 '로') */
function ro(word: string): string {
  const c = word.trim().charCodeAt(word.trim().length - 1);
  if (c < 0xac00 || c > 0xd7a3) return "(으)로";
  const jong = (c - 0xac00) % 28;
  return jong === 0 || jong === 8 ? "로" : "으로";
}

function hideItem(rec: TodayResponse["recommendation"], id: string): TodayResponse["recommendation"] {
  if (!rec) return rec;
  const drop = <T extends { id: string } | null>(x: T) => (x && x.id === id ? null : x);
  return {
    ...rec,
    outer: drop(rec.outer),
    top: drop(rec.top),
    bottom: drop(rec.bottom),
    legwear: drop(rec.legwear ?? null),
    shoes: drop(rec.shoes),
    extras: rec.extras.filter((e) => e.id !== id),
  };
}

function formatDate(ymd: string) {
  const d = new Date(`${ymd}T00:00:00+09:00`);
  return new Intl.DateTimeFormat("ko-KR", { month: "long", day: "numeric", weekday: "short", timeZone: "Asia/Seoul" }).format(d);
}

function Skeleton() {
  return (
    <div className="space-y-4" aria-busy>
      <div className="h-44 animate-pulse rounded-3xl bg-white dark:bg-slate-900" />
      <div className="h-80 animate-pulse rounded-3xl bg-white dark:bg-slate-900" />
    </div>
  );
}
