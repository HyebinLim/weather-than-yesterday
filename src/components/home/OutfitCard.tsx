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
  onToday,
}: {
  rec: OutfitRecommendation;
  profile: TodayResponse["profile"];
  learnedDays: number;
  /** 하단 피드백 바가 n/14 를 보여 줄 땐 여기선 숨김 (중복 표시 X) */
  showProgress?: boolean;
  onExclude: (id: string, name: string) => void;
  onSwap: (slot: SwapSlot, from: RecItem, to: RecItem) => void;
  /** 오늘만: 챙김(add) / 빼기(remove) / 되돌리기(clear) */
  onToday: (id: string, state: "add" | "remove" | "clear", name: string) => void;
}) {
  const [open, setOpen] = useState<SwapSlot | null>(null);
  const [allExtras, setAllExtras] = useState(false);
  const [allNotes, setAllNotes] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const [adding, setAdding] = useState<null | AddKind>(null);
  const [addQuery, setAddQuery] = useState("");
  const TOP_EXTRAS = 3; // 오늘 꼭 필요한 것만 먼저 (엔진이 중요한 순서로 정렬)
  const extras = allExtras ? rec.extras : rec.extras.slice(0, TOP_EXTRAS);
  const notes = allNotes ? rec.notes : rec.notes.slice(0, 1);
  const catalog = useCatalog();
  // 바지에 신는 양말·스타킹(니삭스 등)은 swap 대신 '오늘 추가'로
  const legUnderPants = !!rec.bottom && !catalog.byId[rec.bottom.id]?.needsLegwear;
  const onepiece = rec.top?.slot === "onepiece";
  const missing = SLOTS.filter(
    ({ key }) => !rec[key] && !rec.removedSlots?.includes(key) && !(key === "bottom" && onepiece),
  ).map(({ key, label }) => ({ key, label: key === "legwear" ? "양말·스타킹" : label }));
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
            if (rec.removedSlots?.includes(key))
              return (
                <li key={key} className="flex items-center gap-3 py-2 text-sm text-slate-400">
                  <span className="grid size-9 place-items-center rounded-xl bg-slate-50 dark:bg-slate-800/60 text-lg">🫥</span>
                  <div className="flex-1">
                    <div className="text-xs">{label}</div>
                    <div>오늘은 빼 두었어요</div>
                  </div>
                  <button
                    onClick={() => onToday(`slot:${key}`, "clear", `${label} 항목`)}
                    className="shrink-0 rounded-full bg-slate-100 px-3 py-1.5 text-xs font-medium text-slate-500 dark:bg-slate-800 dark:text-slate-400"
                  >
                    ＋ 다시 넣기
                  </button>
                </li>
              );
            if (key !== "outer") return null;
            return (
              <li key={key} className="flex items-center gap-3 py-2 text-sm text-slate-400">
                <span className="grid size-9 place-items-center rounded-xl bg-slate-50 dark:bg-slate-800/60 text-lg">✨</span>
                <div className="flex-1">
                  <div className="text-xs">{label}</div>
                  <div>{rec.effectiveTemp >= 23 ? "필요 없어요" : "추천할 아우터가 없어요"}</div>
                </div>
              </li>
            );
          }
          return (
            <ItemRow
              key={key}
              label={item.slot === "onepiece" ? "원피스" : key === "legwear" && legUnderPants ? "양말·스타킹" : label}
              item={item}
              alts={rec.alternatives?.[key] ?? []}
              more={open === key ? moreChoices(key, item, rec, catalog, profile) : []}
              open={open === key}
              onToggle={() => setOpen(open === key ? null : key)}
              onPick={(to) => {
                setOpen(null);
                if (key === "legwear" && legUnderPants) {
                  if (item.checked) onToday(item.id, "clear", item.name);
                  onToday(to.id, "add", to.name);
                } else onSwap(key, item, to);
              }}
              onRemoveToday={() => {
                setOpen(null);
                if (item.checked) onToday(item.id, "clear", item.name);
                onToday(`slot:${key}`, "remove", `${key === "legwear" ? "양말·스타킹" : item.slot === "onepiece" ? "원피스" : label} 항목`);
              }}
              onExclude={() => {
                setOpen(null);
                onExclude(item.id, item.name);
              }}
            />
          );
        })}
      </ul>

      {/* 비어 있는 항목은 직접 넣는다 (여름 아우터, 바지 안 양말 등). 오늘 뺀 항목은 그 줄의 '다시 넣기'로 */}
      {missing.length > 0 && (
        <div className="pb-1">
          <div className="flex flex-wrap gap-1.5">
            {missing.map(({ key, label }) => (
              <button
                key={key}
                type="button"
                onClick={() => setAdding(adding === key ? null : key)}
                aria-expanded={adding === key}
                className={`rounded-full border border-dashed px-3 py-1 text-xs ${
                  adding === key
                    ? "border-blue-400 text-blue-600 dark:text-blue-300"
                    : "border-slate-300 text-slate-500 dark:border-slate-600 dark:text-slate-400"
                }`}
              >
                {adding === key ? "닫기" : `＋ ${label}`}
              </button>
            ))}
          </div>
          {adding && adding !== "extra" && (
            <AddPicker
              kind={adding}
              catalog={catalog}
              query={addQuery}
              onQuery={setAddQuery}
              hide={new Set(profile.excluded_items)}
              stats={profile.item_stats}
              onPick={(it) => {
                setAdding(null);
                setAddQuery("");
                onToday(it.id, "add", it.name);
              }}
            />
          )}
        </div>
      )}

      <div className="mt-2 rounded-2xl bg-slate-50 dark:bg-slate-800/60 p-2.5">
        <div className="mb-1.5 flex items-baseline justify-between gap-2">
          <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">챙길 것</span>
          <span className="text-[11px] text-slate-400">눌러서 ✓ 챙긴 것 표시</span>
        </div>
        <div className="flex flex-wrap gap-2">
          {extras.map((e) =>
            removing === e.id ? (
              <span key={e.id} className="inline-flex items-center gap-1 rounded-full bg-white py-1 pl-3 pr-1 text-xs shadow-sm dark:bg-slate-900">
                {e.emoji}
                <button
                  onClick={() => {
                    setRemoving(null);
                    onToday(e.id, e.checked && e.reason === "직접 추가" ? "clear" : "remove", e.name);
                  }}
                  className="rounded-full bg-slate-100 px-2.5 py-1 font-medium dark:bg-slate-800"
                >
                  오늘만 빼기
                </button>
                <button
                  onClick={() => {
                    setRemoving(null);
                    onExclude(e.id, e.name);
                  }}
                  className="rounded-full bg-rose-50 px-2.5 py-1 font-medium text-rose-600 dark:bg-rose-500/10 dark:text-rose-300"
                >
                  앞으로 빼기
                </button>
                <button onClick={() => setRemoving(null)} aria-label="취소" className="px-1.5 text-slate-400">
                  ↩
                </button>
              </span>
            ) : (
              <span
                key={e.id}
                className={`inline-flex items-center gap-1 rounded-full py-1 pl-1 pr-1.5 text-sm shadow-sm ${
                  e.checked ? "bg-blue-600 text-white" : "bg-white dark:bg-slate-900"
                }`}
              >
                <button
                  onClick={() => onToday(e.id, e.checked ? "clear" : "add", e.name)}
                  aria-pressed={!!e.checked}
                  aria-label={`${e.name} ${e.checked ? "챙김 취소" : "챙겼어요"}`}
                  className="inline-flex items-center gap-1 rounded-full py-0.5 pl-2 pr-1"
                >
                  {e.checked ? "✓" : e.emoji} {e.name}
                  {e.reason && !e.checked && <span className="text-xs text-slate-400">· {e.reason}</span>}
                </button>
                <button
                  onClick={() => setRemoving(e.id)}
                  className={`grid size-5 place-items-center rounded-full text-xs ${
                    e.checked ? "text-white/80 hover:bg-white/20" : "text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700"
                  }`}
                  aria-label={`${e.name} 빼기`}
                  title="빼기"
                >
                  ✕
                </button>
              </span>
            ),
          )}
          {rec.extras.length > TOP_EXTRAS && (
            <button
              type="button"
              onClick={() => setAllExtras(!allExtras)}
              className="rounded-full px-2.5 py-1.5 text-sm font-medium text-blue-600 dark:text-blue-400"
            >
              {allExtras ? "접기" : `+ 더보기 ${rec.extras.length - TOP_EXTRAS}`}
            </button>
          )}
          <button
            type="button"
            onClick={() => setAdding(adding === "extra" ? null : "extra")}
            aria-expanded={adding === "extra"}
            className="rounded-full border border-dashed border-slate-300 px-3 py-1.5 text-sm text-slate-500 dark:border-slate-600 dark:text-slate-400"
          >
            {adding === "extra" ? "닫기" : "＋ 추가"}
          </button>
        </div>
        {adding === "extra" && (
          <AddPicker
            kind="extra"
            catalog={catalog}
            query={addQuery}
            onQuery={setAddQuery}
            hide={new Set([...rec.extras.map((e) => e.id), ...profile.excluded_items])}
            stats={profile.item_stats}
            onPick={(it) => {
              setAdding(null);
              setAddQuery("");
              onToday(it.id, "add", it.name);
            }}
          />
        )}
      </div>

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
  onRemoveToday,
}: {
  label: string;
  item: RecItem;
  alts: RecItem[];
  more: RecItem[];
  open: boolean;
  onToggle: () => void;
  onPick: (to: RecItem) => void;
  onExclude: () => void;
  onRemoveToday?: () => void;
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
            {onRemoveToday && !confirm && (
              <button onClick={onRemoveToday} className="mr-3 text-xs font-medium text-slate-500 dark:text-slate-400">
                오늘은 이 항목 빼기
              </button>
            )}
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

type AddKind = "extra" | "outer" | "top" | "bottom" | "legwear" | "shoes";
const ADD_TITLES: Record<AddKind, string> = {
  extra: "챙길 것",
  outer: "아우터",
  top: "상의",
  bottom: "하의",
  legwear: "양말·스타킹 (바지 안에도)",
  shoes: "신발",
};
const ADD_EXAMPLES: Record<AddKind, string> = {
  extra: "핫팩, 선크림",
  outer: "가디건, 바람막이",
  top: "셔츠, 니트",
  bottom: "슬랙스, 스커트",
  legwear: "니삭스, 기모",
  shoes: "운동화, 부츠",
};

/** '＋ 추가': 양말·스타킹과 챙길 것 전체에서 검색해 오늘 코디에 더한다 (자주 챙긴 것 먼저) */
function AddPicker({
  kind,
  catalog,
  query,
  onQuery,
  hide,
  stats,
  onPick,
}: {
  kind: AddKind;
  catalog: Catalog;
  query: string;
  onQuery: (q: string) => void;
  hide: Set<string>;
  stats: TodayResponse["profile"]["item_stats"];
  onPick: (it: CatalogItem) => void;
}) {
  const q = query.trim().replace(/\s/g, "");
  const groups: { title: string; items: CatalogItem[] }[] = (
    kind === "top"
      ? [
          { title: "상의", items: catalog.of("top") },
          { title: "원피스", items: catalog.of("onepiece") },
        ]
      : [{ title: ADD_TITLES[kind], items: catalog.of(kind) }]
  ).map((g) => ({
    ...g,
    items: g.items
      .filter((i) => !hide.has(i.id) && (!q || i.name.replace(/\s/g, "").includes(q)))
      .sort((a, b) => (stats[b.id]?.n ?? 0) - (stats[a.id]?.n ?? 0)),
  }));
  return (
    <div className="mt-2 rounded-xl bg-white p-2.5 dark:bg-slate-900">
      <input
        type="search"
        value={query}
        onChange={(e) => onQuery(e.target.value)}
        placeholder={`찾기 (예: ${ADD_EXAMPLES[kind]})`}
        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-blue-400 dark:border-slate-700 dark:bg-slate-900"
      />
      {groups.map(
        (g) =>
          g.items.length > 0 && (
            <div key={g.title} className="mt-2">
              <div className="text-[11px] font-semibold text-slate-400">{g.title}</div>
              <div className="mt-1 flex flex-wrap gap-1.5">
                {g.items.map((i) => (
                  <button
                    key={i.id}
                    onClick={() => onPick(i)}
                    className="rounded-full bg-slate-100 px-3 py-1.5 text-sm active:scale-95 dark:bg-slate-800"
                  >
                    {i.emoji} {i.name}
                  </button>
                ))}
              </div>
            </div>
          ),
      )}
      {groups.every((g) => g.items.length === 0) && <p className="mt-2 text-xs text-slate-400">찾는 게 없어요</p>}
      <p className="mt-2 text-[11px] text-slate-400">오늘 코디에 더해요. 자주 챙기는 건 다음부터 먼저 추천해요.</p>
    </div>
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
