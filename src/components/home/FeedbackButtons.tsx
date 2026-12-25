"use client";
import { useState } from "react";
import type { FeedbackDetail } from "@/lib/comfort-local";
import type { Feedback } from "@/lib/types";

const MAIN: { id: Feedback; label: string }[] = [
  { id: "cold", label: "🥶 추웠어" },
  { id: "ok", label: "👌 딱 맞았어" },
  { id: "hot", label: "🥵 더웠어" },
];
/** 추웠어·더웠어만 1초 세부 태그 */
const DETAIL: Record<"cold" | "hot", { id: FeedbackDetail; label: string }[]> = {
  cold: [
    { id: "extremities", label: "🧤 손발·목 시림" },
    { id: "body", label: "🧥 몸통이 추움" },
  ],
  hot: [
    { id: "indoor", label: "🚇 지하철·실내가 더웠음" },
    { id: "outdoor", label: "☀️ 밖에서도 더움" },
  ],
};

/** 추웠어 / 딱 맞았어 / 더웠어 → (추웠어·더웠어면) 어디가? 칩 한 번 더 */
export function FeedbackButtons({
  onPick,
  size = "sm",
}: {
  onPick: (fb: Feedback, detail?: FeedbackDetail) => Promise<void> | void;
  size?: "sm" | "md";
}) {
  const [step, setStep] = useState<"cold" | "hot" | null>(null);
  const [busy, setBusy] = useState(false);
  const send = async (fb: Feedback, detail?: FeedbackDetail) => {
    setBusy(true);
    await onPick(fb, detail);
    setBusy(false);
    setStep(null);
  };
  const chip =
    size === "md"
      ? "rounded-2xl bg-white py-2.5 text-sm font-medium shadow-sm dark:bg-slate-900"
      : "rounded-full bg-slate-100 px-2.5 py-1.5 text-xs font-medium dark:bg-slate-800";
  const cls = `${chip} shrink-0 transition active:scale-95 disabled:opacity-50`;

  if (step) {
    return (
      <div className={`flex items-center gap-1.5 ${size === "md" ? "flex-wrap" : ""}`} role="group" aria-label="어디가요?">
        {DETAIL[step].map((d) => (
          <button key={d.id} type="button" disabled={busy} onClick={() => send(step, d.id)} className={`${cls} ${size === "md" ? "flex-1 px-2" : ""}`}>
            {d.label}
          </button>
        ))}
        <button type="button" disabled={busy} onClick={() => setStep(null)} aria-label="뒤로" className="shrink-0 px-1.5 text-xs text-slate-400">
          ✕
        </button>
      </div>
    );
  }
  return (
    <div className={size === "md" ? "grid grid-cols-3 gap-2" : "flex items-center gap-1.5"}>
      {MAIN.map((m) => (
        <button
          key={m.id}
          type="button"
          disabled={busy}
          onClick={() => (m.id === "ok" ? send("ok") : setStep(m.id))}
          className={cls}
        >
          {m.label}
        </button>
      ))}
    </div>
  );
}
