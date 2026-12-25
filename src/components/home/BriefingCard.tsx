"use client";
import { useEffect, useState } from "react";
import type { Narrative, Tone } from "@/lib/weather/narrative";
import type { Condition } from "@/lib/weather/trend";
import { WeatherBackdrop } from "./WeatherBackdrop";

/** 맑은 낮엔 기온으로 색을 정하고, 그 외엔 날씨(구름·비·눈)와 밤낮으로 배경을 정한다 */
const CLEAR_DAY_BG: Record<Tone, string> = {
  freezing: "from-sky-500 via-blue-600 to-indigo-700",
  cold: "from-sky-400 via-blue-500 to-indigo-600",
  cool: "from-sky-400 to-blue-600",
  mild: "from-sky-400 via-cyan-500 to-teal-500",
  warm: "from-amber-400 via-orange-400 to-sky-500",
  hot: "from-orange-400 via-orange-500 to-rose-500",
};

function backgroundOf(cond: Condition, night: boolean, tone: Tone): string {
  switch (cond) {
    case "snow":
      return night ? "from-slate-700 via-indigo-900 to-slate-900" : "from-slate-400 via-sky-600 to-indigo-700";
    case "rain":
      return night ? "from-slate-800 via-slate-900 to-indigo-950" : "from-slate-500 via-slate-600 to-indigo-800";
    case "cloudy":
      return night ? "from-slate-700 via-slate-800 to-slate-900" : "from-slate-400 via-slate-500 to-slate-600";
    case "partly":
      return night ? "from-indigo-950 via-slate-800 to-slate-700" : "from-sky-400 via-sky-500 to-slate-500";
    default:
      return night ? "from-indigo-950 via-indigo-900 to-violet-900" : CLEAR_DAY_BG[tone];
  }
}

const isNightHour = (h: number) => h >= 18 || h < 6;

export function BriefingCard({ narrative }: { narrative: Narrative | null }) {
  // 밤낮은 사용자 기기 시각 기준 (마운트 후 계산 — 서버 렌더와 어긋나지 않게)
  const [night, setNight] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const update = () => setNight(isNightHour(new Date().getHours()));
    const id = setInterval(update, 60_000);
    const raf = requestAnimationFrame(update);
    return () => {
      clearInterval(id);
      cancelAnimationFrame(raf);
    };
  }, []);

  const n = narrative;
  if (!n) {
    return (
      <section className="rounded-3xl bg-white p-5 text-sm text-slate-500 shadow-sm dark:bg-slate-900 dark:text-slate-400">
        이 시간대의 예보를 아직 불러오지 못했어요.
      </section>
    );
  }

  const pts = n.compare.points;
  return (
    <section
      className={`relative isolate overflow-hidden rounded-3xl bg-gradient-to-br ${backgroundOf(n.condition, night, n.tone)} p-5 pb-12 text-white [text-shadow:0_1px_3px_rgba(15,23,42,.28)] shadow-lg shadow-slate-900/20 transition-colors duration-700`}
    >
      <WeatherBackdrop condition={n.condition} night={night} tone={n.tone} />

      {/* 1층: 결론 한 줄 + 비교 숫자(체감). 오른쪽 위는 해·달 그림 자리라 비워 둔다 (스피커는 카드 밖 칩 줄) */}
      <h2 className="pr-16 text-[22px] font-bold leading-snug [text-shadow:0_1px_8px_rgb(0_0_0/0.15)] [word-break:keep-all]">
        {n.conclusion}
      </h2>
      {pts.length > 1 ? (
        // 하루 흐름: 오전 0° → 저녁 -10° (아래 줄: 어제 같은 시간대)
        <div className="mt-1.5 tabular-nums">
          <p className="flex flex-wrap items-baseline gap-x-2">
            <span className="text-sm text-white/80">{pts[0].label}</span>
            <span className="text-2xl font-bold">{pts[0].today}°</span>
            <span aria-hidden className="text-white/60">→</span>
            <span className="text-sm text-white/80">{pts[1].label}</span>
            <span className="text-3xl font-bold tracking-tight">{pts[1].today}°</span>
            <span className="text-xs text-white/75">체감</span>
          </p>
          {pts[0].yesterday !== null && pts[1].yesterday !== null && (
            <p className="text-xs text-white/75">
              어제 같은 시간 {pts[0].yesterday}° → {pts[1].yesterday}°
            </p>
          )}
        </div>
      ) : (
        <p className="mt-1.5 flex items-baseline gap-2 tabular-nums">
          {pts[0].yesterday !== null && (
            <>
              <span className="text-lg font-semibold text-white/75">어제 {pts[0].yesterday}°</span>
              <span aria-hidden className="text-white/60">→</span>
            </>
          )}
          <span className="text-3xl font-bold tracking-tight">{pts[0].today}°</span>
          <span className="text-xs text-white/75">체감</span>
        </p>
      )}

      {/* 2층: 눈에 띄는 것만 배지로 (평범하면 아무것도 없음) */}
      {/* 설명 문단은 기본 접힘 (🔊는 전체를 읽어 줌) — 토글은 배지 줄 끝에 */}
      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        {n.badges.length > 0 && (
          <ul className="contents" aria-label="오늘 특이사항">
            {n.badges.map((b) => (
              <li
                key={b.key}
                className="rounded-full bg-white/20 px-2.5 py-1 text-xs font-semibold ring-1 ring-white/20 backdrop-blur-sm"
              >
                <span aria-hidden>{b.icon}</span> {b.text}
              </li>
            ))}
          </ul>
        )}
        <button
          type="button"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          className="ml-auto rounded-full bg-slate-900/20 px-2.5 py-1 text-xs font-medium text-white backdrop-blur-sm"
        >
          {open ? "접기 ▴" : "자세히 ▾"}
        </button>
      </div>
      {open && (
        <p className="mt-1 text-[15px] leading-relaxed text-white/95 [text-shadow:0_1px_6px_rgb(0_0_0/0.12)] [word-break:keep-all]">
          {n.body}
        </p>
      )}
    </section>
  );
}
