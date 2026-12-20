"use client";
import { useState } from "react";
import type { TodayResponse } from "@/lib/api-types";
import { OUTER_LABELS } from "@/lib/recommend/catalog";
import type { Feedback, OuterId } from "@/lib/types";

const OPTIONS: { id: Feedback; label: string; emoji: string }[] = [
  { id: "ok", label: "딱 맞았어", emoji: "👌" },
  { id: "cold", label: "좀 추웠어", emoji: "🥶" },
  { id: "hot", label: "좀 더웠어", emoji: "🥵" },
];
const ALL_OUTERS = Object.keys(OUTER_LABELS) as OuterId[];

/** worn: null = 추천대로 입음, "none" = 아우터 없이, 그 외 아우터 id */
export type Worn = string | null;

export function FeedbackCard({
  pending,
  ownedOuters,
  onSubmit,
}: {
  pending: NonNullable<TodayResponse["pendingFeedback"]>;
  ownedOuters: OuterId[];
  onSubmit: (date: string, fb: Feedback, worn: Worn) => Promise<void>;
}) {
  const [sending, setSending] = useState<Feedback | null>(null);
  const [different, setDifferent] = useState(false);
  const [worn, setWorn] = useState<string | null>(null);

  const choices: string[] = (ownedOuters.length ? ownedOuters : ALL_OUTERS).filter((id) => id !== pending.recOuter?.id);
  if (pending.recOuter) choices.push("none");
  const needPick = different && !worn;

  return (
    <section className="rounded-3xl bg-gradient-to-br from-amber-50 to-orange-50 p-4 ring-1 ring-amber-100 dark:from-amber-500/10 dark:to-orange-500/10 dark:ring-amber-500/20">
      <h2 className="font-semibold">{pending.when === "today" ? "오늘 옷차림 어땠나요?" : "어제 추천 어땠나요?"}</h2>
      {pending.outfit && (
        <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">
          {pending.outfit} · 기준 체감 {Math.round(pending.effectiveTemp)}°C
        </p>
      )}

      <div className="mt-3 flex gap-1 rounded-full bg-white/70 p-1 text-sm dark:bg-slate-900/60" role="radiogroup">
        {[
          { v: false, label: "추천대로 입었어" },
          { v: true, label: "다르게 입었어" },
        ].map((o) => (
          <button
            key={String(o.v)}
            role="radio"
            aria-checked={different === o.v}
            onClick={() => {
              setDifferent(o.v);
              setWorn(null);
            }}
            className={`flex-1 rounded-full py-1.5 font-medium transition ${
              different === o.v ? "bg-amber-500 text-white shadow-sm" : "text-slate-600 dark:text-slate-300"
            }`}
          >
            {o.label}
          </button>
        ))}
      </div>

      {different && (
        <div className="mt-3">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            어떤 아우터를 입었나요?{pending.recOuter && ` (추천: ${pending.recOuter.name})`}
          </p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {choices.map((id) => (
              <button
                key={id}
                aria-pressed={worn === id}
                onClick={() => setWorn(id)}
                className={`rounded-full px-3 py-1.5 text-sm transition ${
                  worn === id ? "bg-amber-500 text-white" : "bg-white text-slate-700 dark:bg-slate-900 dark:text-slate-200"
                }`}
              >
                {id === "none" ? "아우터 없이" : OUTER_LABELS[id as OuterId]}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="mt-3 grid grid-cols-3 gap-2">
        {OPTIONS.map((o) => (
          <button
            key={o.id}
            disabled={sending !== null || needPick}
            onClick={async () => {
              setSending(o.id);
              await onSubmit(pending.date, o.id, different ? worn : null);
            }}
            className={`rounded-2xl bg-white py-2.5 text-sm font-medium shadow-sm transition active:scale-95 disabled:opacity-50 dark:bg-slate-900 ${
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
