"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useCatalog } from "@/lib/recommend/use-catalog";
import { supabaseBrowser } from "@/lib/supabase/client";
import { parseWindow } from "@/lib/time";
import type { ColdSensitivity, ItemStats, OuterId, OutdoorTime, Style, UserProfile } from "@/lib/types";
import { PushToggle } from "./PushToggle";

const SENSITIVITY: { id: ColdSensitivity; label: string; sub: string; emoji: string }[] = [
  { id: "cold", label: "추위 많이 탐", sub: "-2°C 보정", emoji: "🥶" },
  { id: "normal", label: "보통", sub: "보정 없음", emoji: "🙂" },
  { id: "hot", label: "더위 많이 탐", sub: "+2°C 보정", emoji: "🥵" },
];
const STYLES: { id: Style; label: string; emoji: string }[] = [
  { id: "office", label: "출근·오피스", emoji: "💼" },
  { id: "casual", label: "캐주얼", emoji: "👟" },
  { id: "sporty", label: "스포티", emoji: "🏃" },
];
const OUTDOOR: { id: OutdoorTime; label: string; sub: string }[] = [
  { id: "10m", label: "10분 이하", sub: "차·실내" },
  { id: "30m", label: "30분", sub: "대중교통" },
  { id: "1h", label: "1시간", sub: "걷기 많음" },
  { id: "3h", label: "3시간+", sub: "야외 위주" },
];

const DEFAULT_MORNING = "07:30-08:30";
const DEFAULT_EVENING = "18:00-18:30";

function splitWindow(w: string): [string, string] {
  const [a, b] = w.split("-");
  return [a, b];
}

export function ProfileForm({ mode }: { mode: "onboarding" | "edit" }) {
  const router = useRouter();
  const supabase = supabaseBrowser();

  const [loaded, setLoaded] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);
  const [sensitivity, setSensitivity] = useState<ColdSensitivity>("normal");
  const [styles, setStyles] = useState<Style[]>([]);
  const [outers, setOuters] = useState<OuterId[]>([]);
  const [skirtOk, setSkirtOk] = useState(false);
  const catalog = useCatalog();
  const ITEM_INDEX = catalog.byId;
  const [outdoor, setOutdoor] = useState<OutdoorTime>("30m");
  const [itemStats, setItemStats] = useState<ItemStats>({});
  const [morning, setMorning] = useState<[string, string]>(splitWindow(DEFAULT_MORNING));
  const [evening, setEvening] = useState<[string, string]>(splitWindow(DEFAULT_EVENING));
  const [showTime, setShowTime] = useState(false);
  const [tempOffset, setTempOffset] = useState(0);
  const [excluded, setExcluded] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return router.replace("/login");
      setUserId(user.id);
      const { data: p } = await supabase.from("user_profiles").select("*").eq("id", user.id).maybeSingle<UserProfile>();
      if (p) {
        if (mode === "onboarding" && p.onboarded_at) return router.replace("/");
        setSensitivity(p.cold_sensitivity);
        setStyles(p.styles ?? []);
        setSkirtOk(!!p.skirt_ok);
        setOuters(p.owned_outers ?? []);
        setOutdoor(p.outdoor_time ?? "30m");
        setItemStats(p.item_stats ?? {});
        setMorning(splitWindow(p.morning_window ?? DEFAULT_MORNING));
        setEvening(splitWindow(p.evening_window ?? DEFAULT_EVENING));
        setTempOffset(p.temp_offset ?? 0);
        setExcluded(p.excluded_items ?? []);
      }
      setLoaded(true);
    })();
  }, [supabase, router, mode]);

  const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  async function save() {
    setError(null);
    const mw = `${morning[0]}-${morning[1]}`;
    const ew = `${evening[0]}-${evening[1]}`;
    for (const w of [mw, ew]) {
      const { start, end } = parseWindow(w);
      if (end <= start) return setError("외출 시간대는 시작이 끝보다 빨라야 해요.");
    }
    if (styles.length === 0) return setError("평소 스타일을 하나 이상 골라 주세요.");
    if (!userId) return;

    setBusy(true);
    const { error } = await supabase.from("user_profiles").upsert({
      id: userId,
      cold_sensitivity: sensitivity,
      styles,
      skirt_ok: skirtOk,
      owned_outers: outers,
      outdoor_time: outdoor,
      morning_window: mw,
      evening_window: ew,
      ...(mode === "onboarding" ? { onboarded_at: new Date().toISOString() } : {}),
    });
    setBusy(false);
    if (error) return setError(error.message);
    router.replace("/");
  }

  async function restore(itemId: string) {
    const { data } = await supabase.rpc("restore_item", { p_item_id: itemId });
    if (data) setExcluded(data as string[]);
  }

  async function forget(itemId: string) {
    const { data } = await supabase.rpc("forget_item", { p_item_id: itemId });
    if (data) setItemStats(data as ItemStats);
  }

  async function resetOffset() {
    if (!userId) return;
    const { error } = await supabase.from("user_profiles").update({ temp_offset: 0 }).eq("id", userId);
    if (!error) setTempOffset(0);
  }

  async function logout() {
    await supabase.auth.signOut();
    router.replace("/login");
  }

  if (!loaded) return <div className="mt-24 text-center text-slate-400">불러오는 중…</div>;

  return (
    <div className="space-y-4">
      <Section n={1} title="추위·더위 성향">
        <div className="grid grid-cols-3 gap-2">
          {SENSITIVITY.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setSensitivity(s.id)}
              aria-pressed={sensitivity === s.id}
              className={`rounded-2xl border-2 px-2 py-3 text-center transition ${
                sensitivity === s.id
                  ? "border-blue-600 bg-blue-50 dark:bg-blue-500/15"
                  : "border-transparent bg-slate-100 dark:bg-slate-800"
              }`}
            >
              <div className="text-2xl">{s.emoji}</div>
              <div className="mt-1 text-sm font-semibold">{s.label}</div>
              <div className="text-xs text-slate-500 dark:text-slate-400">{s.sub}</div>
            </button>
          ))}
        </div>
      </Section>

      <Section n={2} title="평소 스타일" hint="여러 개 골라도 돼요">
        <div className="flex flex-wrap gap-2">
          {STYLES.map((s) => (
            <Chip key={s.id} active={styles.includes(s.id)} onClick={() => setStyles(toggle(styles, s.id))}>
              {s.emoji} {s.label}
            </Chip>
          ))}
          <Chip active={skirtOk} onClick={() => setSkirtOk(!skirtOk)}>
            👗 원피스·치마도 입어요
          </Chip>
        </div>
      </Section>

      <Section n={3} title="갖고 있는 아우터" hint="가진 것 안에서만 추천해요">
        <div className="flex flex-wrap gap-2">
          {catalog.of("outer").map((o) => (
            <Chip key={o.id} small active={outers.includes(o.id)} onClick={() => setOuters(toggle(outers, o.id))}>
              {o.name}
            </Chip>
          ))}
        </div>
      </Section>

      <Section n={4} title="한 번 나가면 바깥에 있는 시간" hint="이동·대기 포함">
        <div className="grid grid-cols-4 gap-2">
          {OUTDOOR.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setOutdoor(c.id)}
              aria-pressed={outdoor === c.id}
              className={`rounded-2xl border-2 px-1 py-2.5 text-center transition ${
                outdoor === c.id
                  ? "border-blue-600 bg-blue-50 dark:bg-blue-500/15"
                  : "border-transparent bg-slate-100 dark:bg-slate-800"
              }`}
            >
              <div className="whitespace-nowrap text-sm font-semibold">{c.label}</div>
              <div className="mt-0.5 whitespace-nowrap text-[11px] text-slate-500 dark:text-slate-400">{c.sub}</div>
            </button>
          ))}
        </div>
      </Section>

      <Section n={5} title="주 외출 시간대">
        <div className="grid grid-cols-2 gap-2 text-sm">
          <div className="rounded-2xl bg-slate-100 dark:bg-slate-800 px-3 py-2">
            <div className="text-xs text-slate-500 dark:text-slate-400">🌅 출근(오전)</div>
            <div className="font-semibold tabular-nums">
              {morning[0]} ~ {morning[1]}
            </div>
          </div>
          <div className="rounded-2xl bg-slate-100 dark:bg-slate-800 px-3 py-2">
            <div className="text-xs text-slate-500 dark:text-slate-400">🌆 퇴근(오후)</div>
            <div className="font-semibold tabular-nums">
              {evening[0]} ~ {evening[1]}
            </div>
          </div>
        </div>
        {!showTime ? (
          <button type="button" onClick={() => setShowTime(true)} className="mt-2 text-sm font-medium text-blue-600 dark:text-blue-400">
            시간 직접 설정하기
          </button>
        ) : (
          <div className="mt-3 space-y-2">
            <TimeRange label="출근" value={morning} onChange={setMorning} />
            <TimeRange label="퇴근" value={evening} onChange={setEvening} />
          </div>
        )}
      </Section>

      {mode === "edit" && (
        <Section n={6} title="알림">
          <PushToggle />
        </Section>
      )}

      {mode === "edit" && (
        <Section n={7} title="학습된 개인화">
          <div className="flex items-center justify-between text-sm">
            <span>
              피드백 보정값{" "}
              <b className="tabular-nums">
                {tempOffset > 0 ? "+" : ""}
                {tempOffset}°C
              </b>
            </span>
            {tempOffset !== 0 && (
              <button type="button" onClick={resetOffset} className="text-blue-600 dark:text-blue-400">
                초기화
              </button>
            )}
          </div>
          <div className="mt-3 text-sm text-slate-500 dark:text-slate-400">앱이 알게 된 내 옷</div>
          {Object.keys(itemStats).length === 0 ? (
            <p className="mt-1 text-sm text-slate-400">피드백 때 알려 주신 옷이 여기 쌓여요</p>
          ) : (
            <div className="mt-2 flex flex-wrap gap-2">
              {Object.entries(itemStats)
                .filter(([id]) => ITEM_INDEX[id])
                .sort((a, b) => b[1].n - a[1].n)
                .map(([id, st]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => forget(id)}
                    className="rounded-full bg-slate-100 px-3 py-1.5 text-sm dark:bg-slate-800"
                    title="잊기"
                  >
                    {ITEM_INDEX[id].emoji} {ITEM_INDEX[id].name}
                    <span className="ml-1 text-xs text-slate-400">
                      {st.n}회{st.shift >= 1 ? " · 얇은 편" : st.shift <= -1 ? " · 따뜻한 편" : ""} ✕
                    </span>
                  </button>
                ))}
            </div>
          )}
          <div className="mt-3 text-sm text-slate-500 dark:text-slate-400">&lsquo;나 이거 없어&rsquo;로 뺀 아이템</div>
          {excluded.length === 0 ? (
            <p className="mt-1 text-sm text-slate-400">아직 없어요</p>
          ) : (
            <div className="mt-2 flex flex-wrap gap-2">
              {excluded.map((id) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => restore(id)}
                  className="rounded-full bg-slate-100 dark:bg-slate-800 px-3 py-1.5 text-sm"
                  title="다시 추천받기"
                >
                  {ITEM_INDEX[id]?.name ?? id} <span className="text-slate-400">↺</span>
                </button>
              ))}
            </div>
          )}
        </Section>
      )}

      {error && <p className="text-sm text-rose-600 dark:text-rose-400">{error}</p>}

      <div className="sticky bottom-4 pt-2">
        <button
          type="button"
          disabled={busy}
          onClick={save}
          className="w-full rounded-2xl bg-blue-600 py-4 text-lg font-semibold text-white shadow-lg shadow-blue-600/30 transition active:scale-[.98] disabled:opacity-50"
        >
          {busy ? "저장 중…" : mode === "onboarding" ? "오늘 뭐 입을지 보기 →" : "저장"}
        </button>
      </div>

      {mode === "edit" && (
        <button type="button" onClick={logout} className="w-full py-2 text-sm text-slate-400">
          로그아웃
        </button>
      )}
    </div>
  );
}

function Section({ n, title, hint, children }: { n: number; title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-3xl bg-white dark:bg-slate-900 p-4 shadow-sm">
      <h2 className="mb-3 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 font-semibold">
        <span className="grid size-5 shrink-0 place-items-center self-center rounded-full bg-blue-600 text-[11px] text-white">{n}</span>
        <span className="whitespace-nowrap">{title}</span>
        {hint && <span className="text-xs font-normal text-slate-400">{hint}</span>}
      </h2>
      {children}
    </section>
  );
}

function Chip({
  active,
  onClick,
  small,
  children,
}: {
  active: boolean;
  onClick: () => void;
  small?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`rounded-full ${small ? "px-3 py-1.5" : "px-4 py-2"} text-sm font-medium transition ${
        active ? "bg-blue-600 text-white" : "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200"
      }`}
    >
      {children}
    </button>
  );
}

function TimeRange({
  label,
  value,
  onChange,
}: {
  label: string;
  value: [string, string];
  onChange: (v: [string, string]) => void;
}) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <span className="w-10 text-slate-500 dark:text-slate-400">{label}</span>
      <input
        type="time"
        value={value[0]}
        onChange={(e) => onChange([e.target.value, value[1]])}
        className="flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 tabular-nums dark:border-slate-700 dark:bg-slate-800 dark:[color-scheme:dark]"
      />
      <span>~</span>
      <input
        type="time"
        value={value[1]}
        onChange={(e) => onChange([value[0], e.target.value])}
        className="flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 tabular-nums dark:border-slate-700 dark:bg-slate-800 dark:[color-scheme:dark]"
      />
    </label>
  );
}
