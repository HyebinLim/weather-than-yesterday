import type { TodayResponse } from "@/lib/api-types";
import type { Tone } from "@/lib/weather/narrative";

/** 색은 '오늘 실제로 얼마나 추운지/더운지' 기준. 어제와의 차이는 문장이 말한다. */
const TONE_BG: Record<Tone, string> = {
  freezing: "from-indigo-600 to-blue-800 shadow-indigo-700/25",
  cold: "from-blue-500 to-indigo-600 shadow-blue-600/25",
  cool: "from-sky-500 to-blue-600 shadow-sky-600/25",
  mild: "from-teal-500 to-sky-600 shadow-teal-600/25",
  warm: "from-amber-400 to-orange-500 shadow-orange-500/25",
  hot: "from-orange-500 to-rose-500 shadow-rose-500/25",
};

export function BriefingCard({ data }: { data: TodayResponse }) {
  const n = data.narrative;
  if (!n) {
    return (
      <section className="rounded-3xl bg-white p-5 text-sm text-slate-500 shadow-sm">
        외출 시간대의 예보를 아직 불러오지 못했어요.
      </section>
    );
  }
  return (
    <section className={`rounded-3xl bg-gradient-to-br ${TONE_BG[n.tone]} p-5 text-white shadow-lg`}>
      <h2 className="text-[22px] font-bold leading-snug [word-break:keep-all]">{n.headline}</h2>
      <p className="mt-3 text-[15px] leading-relaxed text-white/95 [word-break:keep-all]">{n.body}</p>
      <p className="mt-4 border-t border-white/20 pt-3 text-xs tabular-nums text-white/75">{n.facts}</p>
    </section>
  );
}
