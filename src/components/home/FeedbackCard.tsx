"use client";
import { useState } from "react";
import type { TodayResponse } from "@/lib/api-types";
import type { Feedback } from "@/lib/types";

const OPTIONS: { id: Feedback; label: string; emoji: string }[] = [
  { id: "ok", label: "딱 맞았어", emoji: "👌" },
  { id: "cold", label: "좀 추웠어", emoji: "🥶" },
  { id: "hot", label: "좀 더웠어", emoji: "🥵" },
];

export function FeedbackCard({
  pending,
  onSubmit,
}: {
  pending: NonNullable<TodayResponse["pendingFeedback"]>;
  onSubmit: (date: string, fb: Feedback) => Promise<void>;
}) {
  const [sending, setSending] = useState<Feedback | null>(null);

  return (
    <section className="rounded-3xl bg-gradient-to-br from-amber-50 dark:from-amber-500/10 to-orange-50 dark:to-orange-500/10 p-4 ring-1 ring-amber-100 dark:ring-amber-500/20">
      <h2 className="font-semibold">어제 추천 어땠나요?</h2>
      {pending.outfit && (
        <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">
          {pending.outfit} · 기준 체감 {Math.round(pending.effectiveTemp)}°C
        </p>
      )}
      <div className="mt-3 grid grid-cols-3 gap-2">
        {OPTIONS.map((o) => (
          <button
            key={o.id}
            disabled={sending !== null}
            onClick={async () => {
              setSending(o.id);
              await onSubmit(pending.date, o.id);
            }}
            className={`rounded-2xl bg-white dark:bg-slate-900 py-2.5 text-sm font-medium shadow-sm transition active:scale-95 disabled:opacity-60 ${
              sending === o.id ? "ring-2 ring-amber-400" : ""
            }`}
          >
            <span className="mr-1">{o.emoji}</span>
            {o.label}
          </button>
        ))}
      </div>
    </section>
  );
}
