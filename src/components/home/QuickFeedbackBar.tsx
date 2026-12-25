"use client";
import type { FeedbackDetail } from "@/lib/comfort-local";
import type { Feedback } from "@/lib/types";
import { FeedbackButtons } from "./FeedbackButtons";

/** 하단 얇은 1탭 피드백 바 — 알림 없이도 개인화 루프(temp_offset·알아가는 중 n/14)를 바로 체감 */
export function QuickFeedbackBar({
  when,
  learnedDays,
  onSubmit,
}: {
  when: "today" | "yesterday";
  learnedDays: number;
  onSubmit: (fb: Feedback, detail?: FeedbackDetail) => Promise<void> | void;
}) {
  return (
    <section className="flex flex-wrap items-center gap-x-2 gap-y-1.5 rounded-2xl bg-white px-3 py-2 shadow-sm dark:bg-slate-900">
      <div className="min-w-[7.5rem] flex-1 leading-tight">
        <div className="truncate text-sm font-semibold">{when === "today" ? "오늘" : "어제"} 옷 어땠어요?</div>
        <div className="text-[11px] text-slate-400 tabular-nums">🤝 {Math.min(learnedDays, 14)}/14일 알아가는 중</div>
      </div>
      <FeedbackButtons onPick={onSubmit} />
    </section>
  );
}
