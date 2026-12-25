"use client";
import type { Basis, TodayView } from "@/lib/api-types";

const ORDER: Basis[] = ["morning", "evening", "now"];

/** 비교·추천 기준 시간 칩: 첫 외출(07:30) | 귀가(18:00) | 지금 — 오른쪽 끝에 스피커 같은 보조 버튼 */
export function BasisChips({
  views,
  basis,
  onChange,
  right,
}: {
  views: Record<Basis, TodayView>;
  basis: Basis;
  onChange: (b: Basis) => void;
  right?: React.ReactNode;
}) {
  return (
    <div className="flex items-center gap-2">
      <div role="tablist" aria-label="비교 기준 시간" className="flex min-w-0 flex-1 gap-1 rounded-full bg-white p-1 shadow-sm dark:bg-slate-900">
        {ORDER.map((b) => {
          const v = views[b];
          const on = b === basis;
          return (
            <button
              key={b}
              type="button"
              role="tab"
              aria-selected={on}
              onClick={() => onChange(b)}
              className={`min-w-0 flex-1 truncate rounded-full px-2 py-1.5 text-xs font-medium transition ${
                on ? "bg-blue-600 text-white" : "text-slate-500 dark:text-slate-400"
              }`}
            >
              {v.label}
              {b !== "now" && <span className={`ml-1 tabular-nums ${on ? "text-white/80" : "text-slate-400"}`}>{v.time}</span>}
            </button>
          );
        })}
      </div>
      {right}
    </div>
  );
}
