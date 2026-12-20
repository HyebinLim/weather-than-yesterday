"use client";
import { useState } from "react";
import type { TodayResponse, WornSlot } from "@/lib/api-types";
import type { Catalog, CatalogItem } from "@/lib/recommend/catalog";
import { useCatalog } from "@/lib/recommend/use-catalog";
import type { Feedback, ItemStats } from "@/lib/types";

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

/** 아우터 기본 목록: 입어 본 적 없는 사람에게 먼저 보여 줄 흔한 아우터 */
const COMMON_OUTERS = ["cardigan", "jacket_trench", "fleece", "light_padding", "wool_coat", "short_padding", "long_padding"];

/** 고를 수 있는 옷: main 은 바로 보이고, more 는 '더 보기'로 (덜 흔한 아우터, 평소 안 입는 치마·원피스) */
function choicesFor(
  slot: WornSlot,
  catalog: Catalog,
  current: string | null,
  stats: ItemStats,
  skirtOk: boolean,
): { main: string[]; more: string[] } {
  const ids = (list: CatalogItem[]) =>
    list
      .map((i, k) => ({ id: i.id, k }))
      .sort((a, b) => (stats[b.id]?.n ?? 0) - (stats[a.id]?.n ?? 0) || a.k - b.k)
      .map((x) => x.id);
  let main: CatalogItem[];
  let more: CatalogItem[] = [];
  if (slot === "outer") {
    // 입어 본 아우터 + 흔한 아우터 + 지금 고른 것 → 바로 보이고, 나머지는 '더 보기'
    const all = catalog.of("outer");
    const front = (o: CatalogItem) => (stats[o.id]?.n ?? 0) > 0 || COMMON_OUTERS.includes(o.id) || o.id === current;
    main = all.filter(front);
    more = all.filter((o) => !front(o));
  } else if (slot === "top") {
    main = [...catalog.of("top"), ...(skirtOk ? catalog.of("onepiece") : [])];
    more = skirtOk ? [] : catalog.of("onepiece");
  } else if (slot === "bottom") {
    const all = catalog.of("bottom");
    main = all.filter((b) => skirtOk || !b.needsLegwear);
    more = skirtOk ? [] : all.filter((b) => b.needsLegwear);
  } else {
    main = catalog.of(slot);
  }
  return { main: [...ids(main), ...(OPTIONAL.includes(slot) ? ["none"] : [])], more: ids(more) };
}

/** 한 슬롯의 선택지: 검색 + 더 보기 */
function SlotPicker({
  choices,
  current,
  nameOf,
  onPick,
}: {
  choices: { main: string[]; more: string[] };
  current: string | null;
  nameOf: (id: string) => string;
  onPick: (id: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [showMore, setShowMore] = useState(false);
  const q = query.trim().replace(/\s/g, "");
  const match = (id: string) => !q || nameOf(id).replace(/\s/g, "").includes(q);
  const list = q ? [...choices.main, ...choices.more].filter(match) : showMore ? [...choices.main, ...choices.more] : choices.main;
  const total = choices.main.length + choices.more.length;

  return (
    <div className="px-3 pb-3">
      {total > 10 && (
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="찾기 (예: 니트, 스타킹)"
          className="mb-2 w-full rounded-xl border border-amber-100 bg-white px-3 py-2 text-sm outline-none focus:border-amber-400 dark:border-slate-700 dark:bg-slate-800"
        />
      )}
      <div className="flex flex-wrap gap-1.5">
        {list.map((id) => (
          <button
            key={id}
            type="button"
            aria-pressed={current === id}
            onClick={() => onPick(id)}
            className={`rounded-full px-3 py-1.5 transition ${
              current === id ? "bg-amber-500 text-white" : "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200"
            }`}
          >
            {nameOf(id)}
          </button>
        ))}
        {list.length === 0 && <span className="py-1.5 text-xs text-slate-400">찾는 옷이 없어요. 가장 비슷한 걸 골라 주세요</span>}
        {!q && !showMore && choices.more.length > 0 && (
          <button
            type="button"
            onClick={() => setShowMore(true)}
            className="rounded-full border border-dashed border-amber-300 px-3 py-1.5 text-amber-700 dark:border-amber-500/40 dark:text-amber-300"
          >
            + 더 보기 {choices.more.length}
          </button>
        )}
      </div>
    </div>
  );
}

export function FeedbackCard({
  pending,
  itemStats,
  skirtOk,
  onSubmit,
}: {
  pending: NonNullable<TodayResponse["pendingFeedback"]>;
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
                  <SlotPicker
                    choices={choicesFor(slot, catalog, cur, itemStats, skirtOk)}
                    current={cur}
                    nameOf={nameOf}
                    onPick={(id) => {
                      setWorn({ ...worn, [slot]: id });
                      setOpen(null);
                    }}
                  />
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
