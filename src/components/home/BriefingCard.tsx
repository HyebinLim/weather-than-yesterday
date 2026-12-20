import type { TodayResponse, WindowCompare } from "@/lib/api-types";
import { ptyLabel, WIND_STRONG, type WindowSummary } from "@/lib/weather/summary";

function weatherEmoji(s: WindowSummary, hour: number) {
  if (s.pty === 3) return "🌨️";
  if (s.pty === 2) return "🌨️";
  if (s.pty === 1 || s.pty === 4) return "🌧️";
  if (s.pop >= 60) return "🌦️";
  if (s.wind >= WIND_STRONG) return "🌬️";
  return hour < 6 || hour >= 19 ? "🌙" : "⛅";
}

export function BriefingCard({ data }: { data: TodayResponse }) {
  const diff = data.briefing.feelsDiff;
  const tone =
    diff == null ? "from-sky-500 to-blue-600" : diff <= -3 ? "from-indigo-500 to-blue-700" : diff >= 3 ? "from-orange-400 to-rose-500" : "from-sky-500 to-blue-600";

  return (
    <section className={`overflow-hidden rounded-3xl bg-gradient-to-br ${tone} p-5 text-white shadow-lg shadow-blue-600/20`}>
      <p className="text-xs font-medium text-white/75">어제 같은 시간대와 비교</p>
      <h2 className="mt-1 text-[22px] font-bold leading-snug">{data.briefing.text}</h2>

      <div className="mt-4 grid grid-cols-2 gap-2">
        {data.windows.map((w) => (
          <WindowTile key={w.label} w={w} />
        ))}
      </div>
    </section>
  );
}

function WindowTile({ w }: { w: WindowCompare }) {
  const t = w.today;
  if (!t) {
    return (
      <div className="rounded-2xl bg-white/15 p-3 text-sm backdrop-blur">
        <div className="text-xs text-white/75">
          {w.label} {w.window.replace("-", "~")}
        </div>
        <div className="mt-2 text-white/80">예보 없음</div>
      </div>
    );
  }
  const y = w.yesterday;
  const d = y ? Math.round(t.feels - y.feels) : null;

  return (
    <div className="rounded-2xl bg-white/15 p-3 backdrop-blur">
      <div className="flex items-center justify-between text-xs text-white/80">
        <span className="font-semibold text-white">{w.label}</span>
        <span className="tabular-nums">{w.window.replace("-", "~")}</span>
      </div>
      <div className="mt-1 flex items-end gap-1.5">
        <span className="text-3xl">{weatherEmoji(t, t.hours[0])}</span>
        <span className="text-3xl font-bold tabular-nums">{Math.round(t.temp)}°</span>
      </div>
      <dl className="mt-1 space-y-0.5 text-xs text-white/90">
        <div className="flex justify-between">
          <dt>체감</dt>
          <dd className="tabular-nums">
            {Math.round(t.feels)}°
            {d != null && d !== 0 && (
              <span className={`ml-1 font-semibold ${d < 0 ? "text-sky-100" : "text-amber-100"}`}>
                ({d > 0 ? "+" : ""}
                {d})
              </span>
            )}
          </dd>
        </div>
        <div className="flex justify-between">
          <dt>바람</dt>
          <dd className="tabular-nums">
            {t.wind}m/s{t.wind >= WIND_STRONG && " 💨"}
          </dd>
        </div>
        <div className="flex justify-between">
          <dt>강수</dt>
          <dd>{ptyLabel(t)}</dd>
        </div>
        {y && (
          <div className="flex justify-between text-white/65">
            <dt>어제</dt>
            <dd className="tabular-nums">체감 {Math.round(y.feels)}°</dd>
          </div>
        )}
      </dl>
    </div>
  );
}
