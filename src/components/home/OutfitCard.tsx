"use client";
import { useState } from "react";
import type { TodayResponse } from "@/lib/api-types";
import type { OutfitRecommendation, RecItem, SwapSlot } from "@/lib/recommend/engine";

const SLOTS: { key: "outer" | "top" | "bottom" | "legwear" | "shoes"; label: string }[] = [
  { key: "outer", label: "아우터" },
  { key: "top", label: "상의" },
  { key: "bottom", label: "하의" },
  { key: "legwear", label: "스타킹" },
  { key: "shoes", label: "신발" },
];

export function OutfitCard({
  rec,
  profile,
  learnedDays,
  onExclude,
  onSwap,
}: {
  rec: OutfitRecommendation;
  profile: TodayResponse["profile"];
  learnedDays: number;
  onExclude: (id: string, name: string) => void;
  onSwap: (slot: SwapSlot, from: RecItem, to: RecItem) => void;
}) {
  const [open, setOpen] = useState<SwapSlot | null>(null);
  const offsetText = [
    profile.cold_sensitivity === "cold" ? "추위 -2" : profile.cold_sensitivity === "hot" ? "더위 +2" : null,
    profile.temp_offset !== 0 ? `학습 ${profile.temp_offset > 0 ? "+" : ""}${profile.temp_offset}` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <section className="rounded-3xl bg-white dark:bg-slate-900 p-5 shadow-sm">
      <div className="flex items-start justify-between">
        <div>
          <h2 className="text-lg font-bold">오늘의 추천 코디</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            내 기준 체감 <b className="tabular-nums text-slate-700 dark:text-slate-200">{Math.round(rec.effectiveTemp)}°C</b>
            {offsetText && ` (${offsetText})`}
          </p>
          <LearnProgress days={learnedDays} />
        </div>
        <div className="flex gap-1">
          {rec.flags.rain && <Badge>☔ 비</Badge>}
          {rec.flags.snow && <Badge>❄️ 눈</Badge>}
          {rec.flags.windy && <Badge>💨 바람</Badge>}
          {rec.layering && <Badge>🧅 레이어링</Badge>}
        </div>
      </div>

      <ul className="mt-4 divide-y divide-slate-100 dark:divide-slate-800">
        {SLOTS.map(({ key, label }) => {
          const item = rec[key];
          if (!item) {
            if (key !== "outer") return null;
            return (
              <li key={key} className="flex items-center gap-3 py-3 text-sm text-slate-400">
                <span className="grid size-11 place-items-center rounded-2xl bg-slate-50 dark:bg-slate-800/60 text-xl">✨</span>
                <div>
                  <div className="text-xs">{label}</div>
                  <div>{rec.effectiveTemp >= 23 ? "필요 없어요" : "추천할 아우터가 없어요"}</div>
                </div>
              </li>
            );
          }
          return (
            <ItemRow
              key={key}
              label={item.slot === "onepiece" ? "원피스" : label}
              item={item}
              alts={rec.alternatives?.[key] ?? []}
              open={open === key}
              onToggle={() => setOpen(open === key ? null : key)}
              onPick={(to) => {
                setOpen(null);
                onSwap(key, item, to);
              }}
              onExclude={() => {
                setOpen(null);
                onExclude(item.id, item.name);
              }}
            />
          );
        })}
      </ul>

      {rec.extras.length > 0 && (
        <div className="mt-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 p-3">
          <div className="mb-2 text-xs font-semibold text-slate-500 dark:text-slate-400">챙길 것</div>
          <div className="flex flex-wrap gap-2">
            {rec.extras.map((e) => (
              <span key={e.id} className="inline-flex items-center gap-1 rounded-full bg-white dark:bg-slate-900 py-1.5 pl-3 pr-1.5 text-sm shadow-sm">
                {e.emoji} {e.name}
                {e.reason && <span className="text-xs text-slate-400">· {e.reason}</span>}
                <button
                  onClick={() => onExclude(e.id, e.name)}
                  className="ml-0.5 grid size-5 place-items-center rounded-full text-xs text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700"
                  aria-label={`${e.name} 없음`}
                  title="나 이거 없어"
                >
                  ✕
                </button>
              </span>
            ))}
          </div>
        </div>
      )}

      {rec.notes.length > 0 && (
        <ul className="mt-3 space-y-1 text-xs text-slate-500 dark:text-slate-400">
          {rec.notes.map((n) => (
            <li key={n}>• {n}</li>
          ))}
        </ul>
      )}
    </section>
  );
}

function ItemRow({
  label,
  item,
  alts,
  open,
  onToggle,
  onPick,
  onExclude,
}: {
  label: string;
  item: RecItem;
  alts: RecItem[];
  open: boolean;
  onToggle: () => void;
  onPick: (to: RecItem) => void;
  onExclude: () => void;
}) {
  const [confirm, setConfirm] = useState(false);
  return (
    <li className="py-3">
      <div className="flex items-center gap-3">
        <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-blue-50 dark:bg-blue-500/15 text-xl">{item.emoji}</span>
        <div className="min-w-0 flex-1">
          <div className="text-xs text-slate-400">{label}</div>
          <div className="font-semibold">{item.name}</div>
          {item.reason && <div className="text-xs leading-snug text-blue-600 dark:text-blue-400">{item.reason}</div>}
        </div>
        <button
          onClick={onToggle}
          aria-expanded={open}
          className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-medium active:scale-95 ${
            open ? "bg-blue-600 text-white" : "bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400"
          }`}
        >
          {open ? "닫기" : "바꾸기"}
        </button>
      </div>

      {open && (
        <div className="mt-2.5 rounded-2xl bg-slate-50 p-3 dark:bg-slate-800/60">
          <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">오늘은 이걸로</div>
          {alts.length > 0 ? (
            <div className="mt-2 flex flex-wrap gap-2">
              {alts.map((a) => (
                <button
                  key={a.id}
                  onClick={() => onPick(a)}
                  className="rounded-full bg-white px-3 py-1.5 text-sm shadow-sm active:scale-95 dark:bg-slate-900"
                >
                  {a.emoji} {a.name}
                </button>
              ))}
            </div>
          ) : (
            <p className="mt-1 text-sm text-slate-400">비슷한 다른 옷이 없어요</p>
          )}
          <p className="mt-2 text-[11px] leading-snug text-slate-400 [word-break:keep-all]">
            오늘만 바꿔요. 자주 바꾸는 옷은 앞으로 덜 추천해요.
          </p>
          <div className="mt-2 border-t border-slate-200 pt-2 dark:border-slate-700">
            {confirm ? (
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-slate-500 dark:text-slate-400">앞으로 아예 추천하지 않을까요?</span>
                <span className="flex shrink-0 gap-1">
                  <button onClick={() => setConfirm(false)} className="rounded-full px-2.5 py-1.5 text-slate-500 dark:text-slate-400">
                    취소
                  </button>
                  <button onClick={onExclude} className="rounded-full bg-rose-500 px-3 py-1.5 font-semibold text-white">
                    빼기
                  </button>
                </span>
              </div>
            ) : (
              <button onClick={() => setConfirm(true)} className="text-xs text-slate-400 underline-offset-2 hover:underline">
                🚫 이 옷은 없어요 · 안 입어요
              </button>
            )}
          </div>
        </div>
      )}
    </li>
  );
}

function Badge({ children }: { children: React.ReactNode }) {
  return <span className="whitespace-nowrap rounded-full bg-slate-100 dark:bg-slate-800 px-2 py-1 text-[11px] font-medium">{children}</span>;
}

export const LEARN_GOAL = 14;

/** 처음 2주: 알아가는 중 n/14, 그 뒤: 맞춤 추천 중 */
function LearnProgress({ days }: { days: number }) {
  if (days >= LEARN_GOAL) {
    return <p className="mt-1.5 text-xs font-medium text-blue-600 dark:text-blue-400">✨ 내 체질과 옷에 맞춘 추천이에요</p>;
  }
  return (
    <div className="mt-1.5 w-44">
      <div className="flex justify-between text-[11px] text-slate-500 dark:text-slate-400">
        <span>🤝 알아가는 중</span>
        <span className="tabular-nums">
          {days}/{LEARN_GOAL}일
        </span>
      </div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
        <div className="h-full rounded-full bg-blue-500 transition-all" style={{ width: `${Math.max(4, (days / LEARN_GOAL) * 100)}%` }} />
      </div>
    </div>
  );
}
