"use client";
import { useState } from "react";
import type { TodayResponse, WornSlot } from "@/lib/api-types";
import type { Catalog, CatalogItem } from "@/lib/recommend/catalog";
import { useCatalog } from "@/lib/recommend/use-catalog";
import type { Feedback, ItemStats, OuterId } from "@/lib/types";

const OPTIONS: { id: Feedback; label: string; emoji: string }[] = [
  { id: "ok", label: "딱 맞았어", emoji: "👌" },
  { id: "cold", label: "좀 추웠어", emoji: "🥶" },
  { id: "hot", label: "좀 더웠어", emoji: "🥵" },
];
const SLOTS: { slot: WornSlot; label: string }[] = [
  { slot: "outer", label: "아우터" },
  { slot: "top", label: "상의" },
  { slot: "bottom", label: "하의" },
  { slot: "legwear", label: "스타킹" },
  { slot: "shoes", label: "신발" },
];
/** 비워 둘 수 있는 슬롯 (원피스면 하의 없음, 맨다리면 스타킹 없음) */
const OPTIONAL: WornSlot[] = ["outer", "bottom", "legwear"];

/** 바꿔 입은 슬롯만: { outer: "fleece", top: "top_hoodie" } — 비어 있으면 추천대로 입은 것 */
export type Worn = Partial<Record<WornSlot, string>>;

function choicesFor(slot: WornSlot, catalog: Catalog, ownedOuters: OuterId[], stats: ItemStats, skirtOk: boolean): string[] {
  const byFamiliar = (list: CatalogItem[]) =>
    list.map((i) => i.id).sort((a, b) => (stats[b]?.n ?? 0) - (stats[a]?.n ?? 0));
  const outers = catalog.of("outer").map((o) => o.id);
  const list =
    slot === "outer"
      ? ownedOuters.length
        ? ownedOuters.filter((id) => outers.includes(id))
        : outers
      : slot === "top"
        ? byFamiliar([...catalog.of("top"), ...(skirtOk ? catalog.of("onepiece") : [])])
        : slot === "bottom"
          ? byFamiliar(catalog.of("bottom").filter((b) => skirtOk || !b.needsLegwear))
          : byFamiliar(catalog.of(slot));
  return OPTIONAL.includes(slot) ? [...list, "none"] : list;
}

export function FeedbackCard({
  pending,
  ownedOuters,
  itemStats,
  skirtOk,
  onSubmit,
}: {
  pending: NonNullable<TodayResponse["pendingFeedback"]>;
  ownedOuters: OuterId[];
  itemStats: ItemStats;
  skirtOk: boolean;
  onSubmit: (date: string, fb: Feedback, worn: Worn) => Promise<void>;
}) {
  const [sending, setSending] = useState<Feedback | null>(null);
  const [different, setDifferent] = useState(false);
  const [worn, setWorn] = useState<Worn>({});
  const [open, setOpen] = useState<WornSlot | null>(null);

  const catalog = useCatalog();
  const nameOf = (id: string) => (id === "none" ? "안 입음" : (catalog.byId[id]?.name ?? id));
  const recId = (slot: WornSlot) => pending.rec[slot]?.id ?? (OPTIONAL.includes(slot) ? "none" : null);
  const current = (slot: WornSlot) => worn[slot] ?? recId(slot);
  // 스타킹 줄은 치마·원피스를 입는 사람에게만
  const slots = SLOTS.filter(({ slot }) => slot !== "legwear" || skirtOk || pending.rec.legwear);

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
              setWorn({});
              setOpen(o.v ? "outer" : null);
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
        <div className="mt-3 divide-y divide-amber-100 overflow-hidden rounded-2xl bg-white/70 text-sm dark:divide-slate-800 dark:bg-slate-900/60">
          <p className="px-3 pt-2.5 pb-1 text-xs text-slate-500 dark:text-slate-400">바꿔 입은 것만 눌러서 고쳐 주세요</p>
          {slots.map(({ slot, label }) => {
            const cur = current(slot);
            const changed = worn[slot] !== undefined && worn[slot] !== recId(slot);
            return (
              <div key={slot}>
                <button
                  type="button"
                  onClick={() => setOpen(open === slot ? null : slot)}
                  aria-expanded={open === slot}
                  className="flex w-full items-center gap-2 px-3 py-2.5 text-left"
                >
                  <span className="w-10 shrink-0 text-xs text-slate-500 dark:text-slate-400">{label}</span>
                  <span className={`min-w-0 flex-1 truncate font-medium ${changed ? "text-amber-600 dark:text-amber-400" : ""}`}>
                    {cur ? nameOf(cur) : "—"}
                  </span>
                  <span className="text-xs text-slate-400">{open === slot ? "▴" : "바꾸기 ▾"}</span>
                </button>
                {open === slot && (
                  <div className="flex flex-wrap gap-1.5 px-3 pb-3">
                    {choicesFor(slot, catalog, ownedOuters, itemStats, skirtOk).map((id) => (
                      <button
                        key={id}
                        type="button"
                        aria-pressed={cur === id}
                        onClick={() => {
                          setWorn({ ...worn, [slot]: id });
                          setOpen(null);
                        }}
                        className={`rounded-full px-3 py-1.5 transition ${
                          cur === id
                            ? "bg-amber-500 text-white"
                            : "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200"
                        }`}
                      >
                        {nameOf(id)}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <div className="mt-3 grid grid-cols-3 gap-2">
        {OPTIONS.map((o) => (
          <button
            key={o.id}
            disabled={sending !== null}
            onClick={async () => {
              setSending(o.id);
              // 추천과 같은 걸 골랐으면 바꾼 게 아니다
              const changed = Object.fromEntries(
                Object.entries(worn).filter(([slot, id]) => id !== recId(slot as WornSlot)),
              ) as Worn;
              await onSubmit(pending.date, o.id, different ? changed : {});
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
