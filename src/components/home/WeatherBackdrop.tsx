import type { Tone } from "@/lib/weather/narrative";
import type { Condition } from "@/lib/weather/trend";

/**
 * 날씨 카드 뒤 그림 (해·달·별·구름·비·눈·더위 아지랑이 + 아래쪽 동네 풍경).
 * 순수 장식이라 스크린리더에서 숨기고, 글자가 잘 읽히도록 아래쪽에만 진하게 그린다.
 */
const DROPS = Array.from({ length: 34 }, (_, i) => ({
  left: (i * 37) % 104 - 2,
  delay: ((i * 53) % 100) / 100,
  dur: 0.55 + ((i * 29) % 30) / 100,
  len: 14 + ((i * 13) % 12),
}));
const RIPPLES = [8, 27, 46, 63, 81, 94].map((left, i) => ({ left, delay: i * 0.37 }));
const FLAKES = Array.from({ length: 26 }, (_, i) => ({
  left: (i * 41) % 100,
  delay: ((i * 67) % 100) / 20,
  dur: 4 + ((i * 31) % 30) / 10,
  size: 3 + ((i * 7) % 4),
}));
// 별은 글자 위에 겹치지 않게 카드 위쪽 여백과 오른쪽 가장자리에만
const STARS = Array.from({ length: 12 }, (_, i) =>
  i < 7
    ? { left: 6 + i * 13, top: 2 + ((i * 17) % 5), delay: ((i * 37) % 30) / 10, big: i % 3 === 0 }
    : { left: 95 + ((i * 3) % 4), top: 24 + (i - 7) * 11, delay: ((i * 37) % 30) / 10, big: false },
);
const HAZE = [12, 34, 58, 80].map((left, i) => ({ left, delay: i * 0.9 }));

export type Scene = "clear" | "hot" | "frost" | "partly" | "cloudy" | "rain" | "snow";

export function sceneOf(condition: Condition, tone: Tone): Scene {
  if (condition === "clear" && (tone === "hot" || tone === "warm")) return "hot";
  // 맑아도 영하권이면 따뜻한 해 대신 작고 창백한 겨울 해
  if (condition === "clear" && (tone === "freezing" || tone === "cold")) return "frost";
  return condition;
}

/** 뭉게구름 한 덩이 (SVG) */
function Cloud({ className, tone = "light" }: { className: string; tone?: "light" | "dark" }) {
  return (
    <svg viewBox="0 0 120 60" className={className}>
      <path
        d="M22 52 C6 52 4 34 18 31 C16 17 34 10 44 20 C50 4 76 4 82 20 C96 14 112 24 106 38 C118 40 116 52 104 52 Z"
        fill={tone === "light" ? "rgba(255,255,255,.9)" : "rgba(226,232,240,.55)"}
      />
    </svg>
  );
}

/** 해 (빛살이 천천히 돈다). frost = 영하권의 작고 창백한 겨울 해 */
function Sun({ hot, frost }: { hot: boolean; frost?: boolean }) {
  if (frost) {
    return (
      <div className="absolute -right-5 -top-5 size-24 opacity-80">
        <svg viewBox="0 0 100 100" className="absolute inset-0">
          {Array.from({ length: 8 }, (_, i) => (
            <rect key={i} x="49" y="6" width="2" height="9" rx="1" fill="rgba(241,245,249,.7)" transform={`rotate(${i * 45} 50 50)`} />
          ))}
        </svg>
        <div className="absolute inset-[30%] rounded-full bg-gradient-to-br from-white to-slate-200 shadow-[0_0_18px_rgba(241,245,249,.6)]" />
      </div>
    );
  }
  return (
    <div className={`absolute ${hot ? "-right-16 -top-16 size-48" : "-right-10 -top-10 size-36"}`}>
      <div className={`absolute inset-0 rounded-full blur-2xl ${hot ? "bg-orange-200/70" : "bg-yellow-100/60"}`} />
      <svg viewBox="0 0 100 100" className="wty-spin absolute inset-0">
        {Array.from({ length: 12 }, (_, i) => (
          <rect
            key={i}
            x="48.5"
            y="2"
            width="3"
            height={hot ? 16 : 12}
            rx="1.5"
            fill={hot ? "rgba(255,237,213,.75)" : "rgba(254,249,195,.8)"}
            transform={`rotate(${i * 30} 50 50)`}
          />
        ))}
      </svg>
      <div
        className={`absolute rounded-full ${hot ? "inset-[26%] bg-gradient-to-br from-yellow-100 to-orange-300" : "inset-[27%] bg-gradient-to-br from-yellow-50 to-yellow-300"} shadow-[0_0_40px_rgba(254,240,138,.7)]`}
      />
    </div>
  );
}

/** 아래쪽 동네 풍경: 언덕 + 건물. 눈이 오면 지붕·언덕에 눈, 밤엔 창문 불빛 */
function Town({ scene, night }: { scene: Scene; night: boolean }) {
  const far = night ? "rgba(15,23,42,.35)" : scene === "rain" || scene === "cloudy" ? "rgba(15,23,42,.18)" : "rgba(255,255,255,.16)";
  const near = night ? "rgba(2,6,23,.45)" : scene === "rain" || scene === "cloudy" ? "rgba(15,23,42,.26)" : "rgba(255,255,255,.22)";
  const buildings = [
    [8, 44, 22],
    [34, 30, 18],
    [56, 52, 26],
    [86, 38, 16],
    [276, 46, 20],
    [300, 28, 24],
    [328, 58, 22],
    [354, 36, 18],
  ];
  return (
    <svg viewBox="0 0 400 110" preserveAspectRatio="xMidYMax slice" className="absolute inset-x-0 bottom-0 h-28 w-full">
      {/* 먼 언덕 */}
      <path d="M0 74 C60 50 120 64 180 56 C250 46 320 66 400 52 V110 H0 Z" fill={far} />
      {/* 건물 */}
      {buildings.map(([x, h, w], i) => (
        <g key={i}>
          <rect x={x} y={96 - h} width={w} height={h + 14} rx="2" fill={near} />
          {scene === "snow" && <rect x={x - 1} y={96 - h - 3} width={w + 2} height="5" rx="2.5" fill="rgba(255,255,255,.9)" />}
          {night &&
            Array.from({ length: Math.floor(h / 12) }, (_, k) => (
              <rect
                key={k}
                x={x + 4 + ((k * 7) % Math.max(4, w - 10))}
                y={96 - h + 6 + k * 11}
                width="4"
                height="4"
                rx="1"
                fill={(i + k) % 3 === 0 ? "rgba(253,224,71,.85)" : "rgba(253,224,71,.25)"}
              />
            ))}
        </g>
      ))}
      {/* 가까운 언덕 */}
      <path
        d="M0 96 C70 84 140 100 210 92 C280 84 340 98 400 90 V110 H0 Z"
        fill={scene === "snow" ? "rgba(255,255,255,.85)" : near}
      />
      {/* 나무 몇 그루 (눈 오면 하얀 모자) */}
      {[132, 160, 236].map((x, i) => (
        <g key={x}>
          <rect x={x - 1.5} y={84} width="3" height="10" fill={near} />
          <circle cx={x} cy={80 - (i % 2) * 3} r={8 + (i % 2) * 2} fill={near} />
          {scene === "snow" && <path d={`M${x - 7} ${76 - (i % 2) * 3} q7 -9 14 0`} fill="rgba(255,255,255,.9)" />}
        </g>
      ))}
    </svg>
  );
}

export function WeatherBackdrop({ condition, night, tone }: { condition: Condition; night: boolean; tone: Tone }) {
  const scene = sceneOf(condition, tone);
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
      {/* 해 / 달 */}
      {(scene === "clear" || scene === "hot" || scene === "frost" || scene === "partly") &&
        (night ? (
          <div className="absolute -right-2 -top-2 size-24">
            <div className="absolute inset-0 rounded-full bg-amber-100/20 blur-xl" />
            <div className="absolute inset-4 rounded-full shadow-[inset_-14px_8px_0_0_#fef3c7]" />
          </div>
        ) : (
          <Sun hot={scene === "hot"} frost={scene === "frost" || (scene === "partly" && (tone === "freezing" || tone === "cold"))} />
        ))}

      {/* 별 */}
      {night &&
        (scene === "clear" || scene === "hot" || scene === "frost" || scene === "partly") &&
        STARS.map((s, i) => (
          <span
            key={i}
            className={`wty-twinkle absolute rounded-full bg-white/90 ${s.big ? "size-1" : "size-[3px]"}`}
            style={{ left: `${s.left}%`, top: `${s.top}%`, animationDelay: `${s.delay}s` }}
          />
        ))}

      {/* 구름 */}
      {scene === "partly" && (
        <>
          <Cloud className="wty-drift absolute right-14 top-10 w-28 opacity-80" />
          <Cloud className="wty-drift-slow absolute -left-6 top-24 w-24 opacity-50" />
        </>
      )}
      {(scene === "cloudy" || scene === "rain" || scene === "snow") && (
        <>
          <Cloud tone={scene === "snow" ? "light" : "dark"} className="wty-drift absolute -right-6 -top-3 w-44 opacity-90" />
          <Cloud tone="dark" className="wty-drift-slow absolute right-24 top-6 w-32 opacity-70" />
          <Cloud tone={scene === "snow" ? "light" : "dark"} className="wty-drift absolute -left-10 top-2 w-36 opacity-50" />
        </>
      )}

      {/* 비: 비스듬한 빗줄기 + 바닥 물방울 파문 */}
      {scene === "rain" && (
        <>
          <div className="absolute inset-0 rotate-[12deg] scale-125">
            {DROPS.map((d, i) => (
              <span
                key={i}
                className="wty-rain absolute -top-8 w-[1.5px] rounded-full bg-gradient-to-b from-transparent to-white/70"
                style={{ left: `${d.left}%`, height: d.len, animationDelay: `${d.delay}s`, animationDuration: `${d.dur}s` }}
              />
            ))}
          </div>
          {RIPPLES.map((r, i) => (
            <span
              key={i}
              className="wty-ripple absolute bottom-2 h-1.5 w-6 rounded-[50%] border border-white/60"
              style={{ left: `${r.left}%`, animationDelay: `${r.delay}s` }}
            />
          ))}
        </>
      )}

      {/* 눈 */}
      {scene === "snow" &&
        FLAKES.map((f, i) => (
          <span
            key={i}
            className="wty-snow absolute -top-2 rounded-full bg-white/90"
            style={{ left: `${f.left}%`, width: f.size, height: f.size, animationDelay: `${f.delay}s`, animationDuration: `${f.dur}s` }}
          />
        ))}

      {/* 더운 날: 땅에서 올라오는 아지랑이 */}
      {scene === "hot" &&
        !night &&
        HAZE.map((h, i) => (
          <svg
            key={i}
            viewBox="0 0 20 60"
            className="wty-haze absolute bottom-6 h-20 w-5"
            style={{ left: `${h.left}%`, animationDelay: `${h.delay}s` }}
          >
            <path d="M10 60 C2 50 18 40 10 30 C2 20 18 10 10 0" stroke="rgba(255,255,255,.55)" strokeWidth="2" fill="none" strokeLinecap="round" />
          </svg>
        ))}

      <Town scene={scene} night={night} />
    </div>
  );
}
