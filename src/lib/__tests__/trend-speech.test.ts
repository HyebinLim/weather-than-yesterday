import { describe, expect, it } from "vitest";
import { normalizeForSpeech, speechText } from "@/lib/speech";
import type { HourWeather, HourlyWeather } from "@/lib/types";
import { buildNarrative } from "@/lib/weather/narrative";
import type { WindowSummary } from "@/lib/weather/summary";
import { buildTrend, hourCondition } from "@/lib/weather/trend";

const hw = (tmp: number, x: Partial<HourWeather> = {}): HourWeather => ({
  tmp, wsd: 1, pty: 0, pop: 0, pcp: 0, sno: 0, reh: 50, sky: 1, ...x,
});
function day(f: (h: number) => HourWeather): HourlyWeather {
  const d: HourlyWeather = {};
  for (let h = 0; h < 24; h++) d[String(h).padStart(2, "0")] = f(h);
  return d;
}

describe("하루 날씨 변화", () => {
  it("맑다가 차츰 비", () => {
    const t = buildTrend(day((h) => (h < 12 ? hw(5) : hw(4, { pty: 1, pop: 80, sky: 4 }))), 6);
    expect(t.sentence).toBe("지금은 맑다가 낮 12시부터 비가 내려요.");
    expect(t.precip).toBe("rain");
    expect(t.slots.map((s) => s.cond)).toEqual(["clear", "clear", "rain", "rain", "rain", "rain"]);
  });

  it("세 구간: 맑음 → 흐림 → 눈", () => {
    const t = buildTrend(day((h) => (h < 12 ? hw(0) : h < 18 ? hw(-1, { sky: 4 }) : hw(-3, { pty: 3, pop: 70 }))), 7);
    expect(t.sentence).toBe("지금은 맑다가 낮 12시부터 흐리고, 저녁 6시부터 눈이 내려요.");
  });

  it("비가 그치는 경우", () => {
    const t = buildTrend(day((h) => (h < 12 ? hw(8, { pty: 1, pop: 90 }) : hw(10))), 6);
    expect(t.sentence).toBe("지금은 비가 오다가 낮 12시부터 그치고 맑아져요.");
  });

  it("오후 늦게 흐리다가 비 (구간을 시간 단위로)", () => {
    const t = buildTrend(day((h) => (h < 17 ? hw(7, { sky: 4 }) : hw(5, { pty: 1, pop: 80, sky: 4 }))), 15);
    expect(t.sentence).toBe("지금은 흐리다가 오후 5시부터 비가 내려요.");
  });

  it("새벽에 보면 '아침엔'", () => {
    const t = buildTrend(day((h) => (h < 12 ? hw(5) : hw(4, { sky: 4 }))), 3);
    expect(t.sentence).toBe("아침엔 맑다가 낮 12시부터 차츰 흐려져요.");
  });

  it("1시간짜리 구름은 무시하고, 1시간 소나기는 말한다", () => {
    expect(buildTrend(day((h) => (h === 14 ? hw(5, { sky: 4 }) : hw(5))), 6).sentence).toBe("오늘은 하루 종일 맑아요.");
    expect(buildTrend(day((h) => (h === 14 ? hw(5, { pty: 4, pop: 60 }) : hw(5))), 6).sentence).toBe(
      "지금은 맑다가 오후 2시부터 비가 오고, 오후 3시부터 그치고 맑아져요.",
    );
  });

  it("변화 없으면 하루 종일", () => expect(buildTrend(day(() => hw(3)), 6).sentence).toBe("오늘은 하루 종일 맑아요."));

  it("이미 지난 시간은 빼고 말한다", () => {
    const t = buildTrend(day((h) => (h < 12 ? hw(5, { pty: 1, pop: 90 }) : hw(6))), 15);
    expect(t.sentence).toBe("오늘은 하루 종일 맑아요.");
    expect(t.slots[0].hour).toBe(15);
  });

  it("강수확률 60% 이상이면 비로 본다", () => expect(hourCondition(hw(5, { pop: 60 }))).toBe("rain"));
});

const w = (temp: number, hours: number[], x: Partial<WindowSummary> = {}): WindowSummary => ({
  window: "", hours, temp, feels: temp, wind: 1, pty: 0, pop: 0, pcp: 0, sno: 0, ...x,
});

describe("문장 + 배경 날씨", () => {
  it("변화 문장이 본문에 들어가고 우산을 챙기라고 한다", () => {
    const hourly = day((h) => (h < 12 ? hw(5) : hw(4, { pty: 1, pop: 80, sky: 4 })));
    const n = buildNarrative([w(5, [7, 8]), w(4, [18], { pty: 1, pop: 80 })], [null, null], "2026-12-20", { hourly, nowHour: 6 })!;
    expect(n.body).toContain("지금은 맑다가 낮 12시부터 비가 내려요. 우산 꼭 챙기세요.");
    expect(n.condition).toBe("rain");
    expect(n.trend.length).toBeGreaterThan(1);
  });

  it("배경은 남은 외출 시간 중 가장 궂은 날씨", () => {
    const hourly = day((h) => (h === 18 ? hw(3, { sky: 4 }) : hw(5, { sky: 3 })));
    const n = buildNarrative([w(5, [7, 8]), w(3, [18])], [null, null], "2026-12-20", { hourly, nowHour: 7 })!;
    expect(n.condition).toBe("cloudy");
  });
});

describe("음성 문장", () => {
  it("기호를 읽기 좋게 바꾼다", () => {
    expect(normalizeForSpeech("어제보다 3도 덜 추워요 🙂")).toBe("어제보다 3도 덜 추워요");
    expect(normalizeForSpeech("기온은 -6°C에서 1°C 사이예요.")).toBe("기온은 영하 6도에서 1도 사이예요.");
    expect(normalizeForSpeech("체감 -6~0°")).toBe("체감 영하 6도에서 0도");
    expect(normalizeForSpeech("최대 12m/s, 확률 30%")).toBe("최대 초속 12미터, 확률 30퍼센트");
  });

  it("브리핑 + 추천 옷차림을 이어 읽는다", () => {
    const n = buildNarrative([w(-5, [7])], [null], "2026-12-20")!;
    const t = speechText(n, {
      outer: { id: "a", name: "숏패딩", emoji: "", slot: "outer" },
      top: { id: "b", name: "도톰한 니트", emoji: "", slot: "top" },
      bottom: null,
      shoes: { id: "c", name: "워커·첼시 부츠", emoji: "", slot: "shoes" },
      extras: [{ id: "d", name: "목도리", emoji: "", slot: "extra" }],
    } as never);
    expect(t).toContain("오늘은 숏패딩, 도톰한 니트, 워커 첼시 부츠 차림을 추천해요. 목도리 챙기세요.");
    expect(t).not.toMatch(/[°🙂🥶]/u);
    // 헤드라인(이모지 제거) 뒤에 마침표가 붙어 본문과 끊어 읽힌다
    expect(t.startsWith("오늘은 꽁꽁 언 날씨예요. ")).toBe(true);
  });
});
