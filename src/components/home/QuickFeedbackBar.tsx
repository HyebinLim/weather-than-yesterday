"use client";
import { useState } from "react";
import type { Feedback } from "@/lib/types";

/** 하단 얇은 1탭 피드백 바 — 알림 없이도 개인화 루프(temp_offset·알아가는 중 n/14)를 바로 체감 */
export function QuickFeedbackBar({
  when,
  learnedDays,
  onSubmit,
}: {
  when: "today" | "yesterday";
  learnedDays: number;
  onSubmit: (fb: Feedback) => Promise<void> | void;
}) {
  const [busy, setBusy] = useState(false);
  const send = async (fb: Feedback) => {
    setBusy(true);
    await onSubmit(fb);
    setBusy(false);
  };
  return (
    <section className="flex items-center gap-2 rounded-2xl bg-white px-3 py-2 shadow-sm dark:bg-slate-900">
      <div className="min-w-0 flex-1 leading-tight">
        <div className="truncate text-sm font-semibold">{when === "today" ? "오늘" : "어제"} 옷 어땠어요?</div>
        <div className="text-[11px] text-slate-400 tabular-nums">🤝 {Math.min(learnedDays, 14)}/14일 알아가는 중</div>
      </div>
      {(
        [
          ["cold", "🥶 추웠어"],
          ["ok", "👌 딱 맞았어"],
          ["hot", "🥵 더웠어"],
        ] as const
      ).map(([fb, label]) => (
        <button
          key={fb}
          type="button"
          disabled={busy}
          onClick={() => send(fb)}
          className="shrink-0 rounded-full bg-slate-100 px-2.5 py-1.5 text-xs font-medium active:scale-95 disabled:opacity-50 dark:bg-slate-800"
        >
          {label}
        </button>
      ))}
    </section>
  );
}
