import type { Condition } from "@/lib/weather/trend";

/** 카드 뒤 장식 레이어 (해·달·별·구름·비·눈). 순수 장식이라 스크린리더에서 숨긴다. */
const DROPS = Array.from({ length: 28 }, (_, i) => ({
  left: (i * 37) % 100,
  delay: ((i * 53) % 100) / 100,
  dur: 0.7 + ((i * 29) % 40) / 100,
}));
const FLAKES = Array.from({ length: 22 }, (_, i) => ({
  left: (i * 41) % 100,
  delay: ((i * 67) % 100) / 20,
  dur: 4 + ((i * 31) % 30) / 10,
  size: 3 + ((i * 7) % 4),
}));
// 별은 글자 위에 겹치지 않게 카드 위쪽 여백과 오른쪽 가장자리에만
const STARS = Array.from({ length: 10 }, (_, i) =>
  i < 6
    ? { left: 8 + i * 15, top: 2 + ((i * 17) % 4), delay: ((i * 37) % 30) / 10 }
    : { left: 96 + ((i * 3) % 3), top: 30 + (i - 6) * 14, delay: ((i * 37) % 30) / 10 },
);

function Clouds({ dense }: { dense?: boolean }) {
  return (
    <>
      <div className="wty-drift absolute -right-10 top-4 h-16 w-44 rounded-full bg-white/25 blur-md" />
      <div className="wty-drift-slow absolute right-16 top-14 h-12 w-32 rounded-full bg-white/20 blur-md" />
      {dense && <div className="wty-drift absolute -left-8 bottom-10 h-14 w-40 rounded-full bg-white/15 blur-md" />}
    </>
  );
}

export function WeatherBackdrop({ condition, night }: { condition: Condition; night: boolean }) {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
      {/* 해 / 달 */}
      {(condition === "clear" || condition === "partly") &&
        (night ? (
          <div className="absolute -bottom-6 -right-6 size-28 rounded-full opacity-30 shadow-[inset_-18px_10px_0_0_#fef3c7]" />
        ) : (
          <div className="wty-sun absolute -right-8 -top-8 size-36 rounded-full bg-yellow-200/60 blur-xl" />
        ))}

      {/* 별 */}
      {night && condition === "clear" &&
        STARS.map((s, i) => (
          <span
            key={i}
            className="wty-twinkle absolute size-[3px] rounded-full bg-white/80"
            style={{ left: `${s.left}%`, top: `${s.top}%`, animationDelay: `${s.delay}s` }}
          />
        ))}

      {condition === "partly" && <Clouds />}
      {(condition === "cloudy" || condition === "rain" || condition === "snow") && <Clouds dense />}

      {condition === "rain" &&
        DROPS.map((d, i) => (
          <span
            key={i}
            className="wty-rain absolute -top-6 h-6 w-px bg-gradient-to-b from-transparent to-white/60"
            style={{ left: `${d.left}%`, animationDelay: `${d.delay}s`, animationDuration: `${d.dur}s` }}
          />
        ))}

      {condition === "snow" &&
        FLAKES.map((f, i) => (
          <span
            key={i}
            className="wty-snow absolute -top-2 rounded-full bg-white/85"
            style={{
              left: `${f.left}%`,
              width: f.size,
              height: f.size,
              animationDelay: `${f.delay}s`,
              animationDuration: `${f.dur}s`,
            }}
          />
        ))}
    </div>
  );
}
