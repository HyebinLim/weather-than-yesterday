"use client";
import { useState } from "react";
import type { TodayResponse } from "@/lib/api-types";
import type { Catalog, CatalogItem } from "@/lib/recommend/catalog";
import type { OutfitRecommendation, RecItem, SwapSlot } from "@/lib/recommend/engine";
import { useCatalog } from "@/lib/recommend/use-catalog";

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
  showProgress = true,
  onExclude,
  onSwap,
}: {
  rec: OutfitRecommendation;
  profile: TodayResponse["profile"];
  learnedDays: number;
  /** 하단 피드백 바가 n/14 를 보여 줄 땐 여기선 숨김 (중복 표시 X) */
  showProgress?: boolean;
  onExclude: (id: string, name: string) => void;
  onSwap: (slot: SwapSlot, from: RecItem, to: RecItem) => void;
}) {
  const [open, setOpen] = useState<SwapSlot | null>(null);
  const [allExtras, setAllExtras] = useState(false);
  const [allNotes, setAllNotes] = useState(false);
  const TOP_EXTRAS = 3; // 오늘 꼭 필요한 것만 먼저 (엔진이 중요한 순서로 정렬)
  const extras = allExtras ? rec.extras : rec.extras.slice(0, TOP_EXTRAS);
  const notes = allNotes ? rec.notes : rec.notes.slice(0, 1);
  const catalog = useCatalog();
  // 실제 체감(타일과 같은 값) → 내 기준 체감: 무엇을 더하고 뺐는지 그대로 보여 준다
  const sign = (n: number) => `${n > 0 ? "+" : ""}${Math.round(n * 10) / 10}`;
  const offsetText = [
    profile.cold_sensitivity === "cold" ? "추위 많이 탐 -2" : profile.cold_sensitivity === "hot" ? "더위 많이 탐 +2" : null,
    profile.temp_offset !== 0 ? `학습 ${sign(profile.temp_offset)}` : null,
    rec.outdoorAdj ? `바깥 시간 ${sign(rec.outdoorAdj)}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const baseAt = rec.baseWindow?.split("-")[0];

  return (
    <section className="rounded-3xl bg-white dark:bg-slate-900 p-4 shadow-sm">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-lg font-bold">오늘의 추천 코디</h2>
        <p className="shrink-0 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
          내 기준 <b className="text-slate-700 dark:text-slate-200">{Math.round(rec.effectiveTemp)}°C</b>
        </p>
      </div>
      {/* 근거 한 줄 (하루 중 가장 추운 때 기준). 개인 보정 내역은 길게 누르면 */}
      <p className="truncate text-xs font-medium text-blue-600 dark:text-blue-400 tabular-nums" title={offsetText || undefined}>
        {rec.basisLine ?? (rec.baseFeels !== undefined ? `${baseAt} 체감 ${Math.round(rec.baseFeels)}°C 기준으로 골랐어요` : "")}
      </p>
      {showProgress && <LearnProgress days={learnedDays} />}

      <ul className="mt-2 divide-y divide-slate-100 dark:divide-slate-800">
        {SLOTS.map(({ key, label }) => {
          const item = rec[key];
          if (!item) {
            if (key !== "outer") return null;
            return (
              <li key={key} className="flex items-center gap-3 py-2 text-sm text-slate-400">
                <span className="grid size-9 place-items-center rounded-xl bg-slate-50 dark:bg-slate-800/60 text-lg">✨</span>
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
              more={open === key ? moreChoices(key, item, rec, catalog, profile) : []}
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
        <div className="mt-2 rounded-2xl bg-slate-50 dark:bg-slate-800/60 p-2.5">
          <div className="mb-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400">챙길 것</div>
          <div className="flex flex-wrap gap-2">
            {extras.map((e) => (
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
            {rec.extras.length > TOP_EXTRAS && (
              <button
                type="button"
                onClick={() => setAllExtras(!allExtras)}
                className="rounded-full px-2.5 py-1.5 text-sm font-medium text-blue-600 dark:text-blue-400"
              >
                {allExtras ? "접기" : `+ 더보기 ${rec.extras.length - TOP_EXTRAS}`}
              </button>
            )}
          </div>
        </div>
      )}

      {rec.notes.length > 0 && (
        <ul className="mt-2 space-y-0.5 text-xs text-slate-500 dark:text-slate-400">
          {notes.map((n) => (
            <li key={n}>• {n}</li>
          ))}
          {rec.notes.length > 1 && (
            <li>
              <button type="button" onClick={() => setAllNotes(!allNotes)} className="text-blue-600 dark:text-blue-400">
                {allNotes ? "접기" : `안내 ${rec.notes.length - 1}개 더`}
              </button>
            </li>
          )}
        </ul>
      )}
    </section>
  );
}

/** '더 보기': 그 칸에 올 수 있는 나머지 옷 전부 — 오늘 기온에 잘 맞는 순, 자주 입은 옷 먼저 */
function moreChoices(
  slot: SwapSlot,
  item: RecItem,
  rec: OutfitRecommendation,
  catalog: Catalog,
  profile: TodayResponse["profile"],
): RecItem[] {
  const kinds: CatalogItem[] =
    slot === "top"
      ? [...catalog.of("top"), ...(profile.skirt_ok ? catalog.of("onepiece") : [])]
      : slot === "bottom"
        ? catalog.of("bottom").filter((b) => profile.skirt_ok || !b.needsLegwear)
        : catalog.of(slot);
  const skip = new Set([item.id, ...(rec.alternatives?.[slot] ?? []).map((a) => a.id), ...(profile.excluded_items ?? [])]);
  const t = rec.effectiveTemp;
  const miss = (i: CatalogItem) => {
    const sh = profile.item_stats[i.id]?.shift ?? 0;
    const [lo, hi] = [i.range[0] + sh, i.range[1] + sh];
    return t < lo ? lo - t : t > hi ? t - hi : 0;
  };
  return kinds
    .filter((i) => !skip.has(i.id))
    .map((i, k) => ({ i, k, m: miss(i), n: profile.item_stats[i.id]?.n ?? 0 }))
    .sort((a, b) => a.m - b.m || b.n - a.n || a.k - b.k)
    .map(({ i, m }) => ({ id: i.id, name: i.name, emoji: i.emoji, slot: i.slot, reason: m >= 6 ? "오늘 날씨엔 안 맞을 수 있어요" : undefined }));
}

function ItemRow({
  label,
  item,
  alts,
  more,
  open,
  onToggle,
  onPick,
  onExclude,
}: {
  label: string;
  item: RecItem;
  alts: RecItem[];
  more: RecItem[];
  open: boolean;
  onToggle: () => void;
  onPick: (to: RecItem) => void;
  onExclude: () => void;
}) {
  const [confirm, setConfirm] = useState(false);
  const [showMore, setShowMore] = useState(false);
  const [query, setQuery] = useState("");
  const q = query.trim().replace(/\s/g, "");
  const all = [...alts, ...more];
  const shown = q ? all.filter((a) => a.name.replace(/\s/g, "").includes(q)) : showMore ? all : alts;
  return (
    <li className="py-2">
      <div className="flex items-center gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-blue-50 dark:bg-blue-500/15 text-lg">{item.emoji}</span>
        <div className="min-w-0 flex-1 leading-tight">
          <div className="text-[11px] text-slate-400">{label}</div>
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
          {(showMore || q) && (
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="찾기 (예: 니트, 부츠)"
              className="mt-2 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-blue-400 dark:border-slate-700 dark:bg-slate-900"
            />
          )}
          <div className="mt-2 flex flex-wrap gap-2">
            {shown.map((a) => (
              <button
                key={a.id}
                onClick={() => onPick(a)}
                title={a.reason}
                className={`rounded-full px-3 py-1.5 text-sm shadow-sm active:scale-95 ${
                  a.reason ? "bg-white/60 text-slate-400 dark:bg-slate-900/60" : "bg-white dark:bg-slate-900"
                }`}
              >
                {a.emoji} {a.name}
              </button>
            ))}
            {shown.length === 0 && <span className="py-1.5 text-xs text-slate-400">찾는 옷이 없어요</span>}
            {!showMore && !q && more.length > 0 && (
              <button
                onClick={() => setShowMore(true)}
                className="rounded-full border border-dashed border-blue-300 px-3 py-1.5 text-sm text-blue-600 dark:border-blue-500/40 dark:text-blue-300"
              >
                + 더 보기 {more.length}
              </button>
            )}
          </div>
          {showMore && !q && (
            <p className="mt-2 text-[11px] text-slate-400">오늘 기온에 잘 맞는 순서예요. 흐린 건 오늘 날씨엔 안 맞을 수 있어요.</p>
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
