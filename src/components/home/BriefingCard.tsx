"use client";
import { useEffect, useState } from "react";
import type { TodayResponse } from "@/lib/api-types";
import type { Tone } from "@/lib/weather/narrative";
import type { Condition } from "@/lib/weather/trend";
import { SpeakButton } from "./SpeakButton";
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

export function BriefingCard({ data }: { data: TodayResponse }) {
  // 밤낮은 사용자 기기 시각 기준 (마운트 후 계산 — 서버 렌더와 어긋나지 않게)
  const [night, setNight] = useState(false);
  useEffect(() => {
    const update = () => setNight(isNightHour(new Date().getHours()));
    const id = setInterval(update, 60_000);
    const raf = requestAnimationFrame(update);
    return () => {
      clearInterval(id);
      cancelAnimationFrame(raf);
    };
  }, []);

  const n = data.narrative;
  if (!n) {
    return (
      <section className="rounded-3xl bg-white p-5 text-sm text-slate-500 shadow-sm dark:bg-slate-900 dark:text-slate-400">
        외출 시간대의 예보를 아직 불러오지 못했어요.
      </section>
    );
  }

  return (
    <section
      className={`relative isolate overflow-hidden rounded-3xl bg-gradient-to-br ${backgroundOf(n.condition, night, n.tone)} p-5 pb-16 text-white [text-shadow:0_1px_3px_rgba(15,23,42,.28)] shadow-lg shadow-slate-900/20 transition-colors duration-700`}
    >
      <WeatherBackdrop condition={n.condition} night={night} tone={n.tone} />

      <div className="flex items-start justify-between gap-3">
        <h2 className="text-[22px] font-bold leading-snug [text-shadow:0_1px_8px_rgb(0_0_0/0.15)] [word-break:keep-all]">
          {n.headline}
        </h2>
        <SpeakButton narrative={n} rec={data.recommendation} />
      </div>
      <p className="mt-3 text-[15px] leading-relaxed text-white/95 [text-shadow:0_1px_6px_rgb(0_0_0/0.12)] [word-break:keep-all]">
        {n.body}
      </p>

      <ul className="mt-4 grid grid-cols-4 gap-2" aria-label="오늘 날씨 요약">
        {n.stats.map((st) => (
          <li
            key={st.key}
            className="flex min-w-0 flex-col items-center rounded-2xl bg-white/15 px-0.5 py-2.5 text-center ring-1 ring-white/15 backdrop-blur-sm"
          >
            <span aria-hidden className="text-base leading-none">
              {st.icon}
            </span>
            <span className="mt-1 whitespace-nowrap text-[11px] leading-tight text-white/80">{st.label}</span>
            <span
              className={`mt-1 whitespace-nowrap font-bold leading-none tabular-nums tracking-tight ${
                st.value.length > 5 ? "text-[15px]" : "text-lg"
              }`}
            >
              {st.value}
            </span>
            {st.sub && <span className="mt-1 text-[11px] leading-tight text-white/75 tabular-nums">{st.sub}</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}
