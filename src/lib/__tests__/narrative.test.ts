import { describe, expect, it } from "vitest";
import { buildNarrative, toneOf } from "@/lib/weather/narrative";
import type { WindowSummary } from "@/lib/weather/summary";

const w = (temp: number, feels = temp, extra: Partial<WindowSummary> = {}): WindowSummary => ({
  window: "07:30-08:30", hours: [7, 8], temp, feels, wind: 1, pty: 0, pop: 0, pcp: 0, sno: 0, ...extra,
});
const D = "2026-12-20";

describe("문장 브리핑 (짧게)", () => {
  it("추운 날은 가장 추운 체감 하나만", () => {
    const n = buildNarrative([w(-5, -5), w(2, 1)], [w(-4, -9), w(-1, -3)], D)!;
    expect(n.headline).toBe("어제보다 체감 4도 덜 추워요 🙂");
    expect(n.body).toContain("단단히 껴입고 나가세요.");
    expect(n.body.split(/(?<=[.!?])\s/).length).toBeGreaterThanOrEqual(2);
    expect(n.keyLine).toBe("오늘 오전 체감 -5°C, 기온 -5°C.");
    expect(n.stats.map((x) => [x.label, x.value, x.sub])).toEqual([
      ["오늘 오전", "-5°", "체감 · 기온 -5°"],
      ["어제 오전", "-9°", "체감 · 기온 -4°"],
      ["바람", "약함", "어제랑 비슷"],
      ["비·눈", "없음", undefined],
    ]);
    expect(n.tone).toBe("freezing");
  });

  it("바람이 세면 헤드라인과 본문에 한 번씩", () => {
    const n = buildNarrative([w(0, -8, { wind: 8 })], [w(3, 1)], D)!;
    expect(n.headline).toBe("어제보다 체감 9도 더 추워요, 바람까지 세요 💨");
    expect(n.body).toContain("바람이 세서 숫자보다 더 춥게 느껴져요. 단단히 껴입고 나가세요.");
    expect(n.body.split(/(?<=[.!?])\s/).length).toBeGreaterThanOrEqual(2);
    expect(n.stats[2]).toMatchObject({ value: "강함", sub: "어제보다 셈" });
  });

  it("비 소식이 있으면 우산", () => {
    const n = buildNarrative([w(14), w(12, 12, { pty: 1, pop: 80 })], [w(14), w(12)], D)!;
    expect(n.headline).toMatch(/^어제(랑|와) 체감이 (비슷해요|거의 같아요) ☔$/);
    expect(n.body).toContain("비 소식이 있어요, 우산 챙기세요. 가벼운 겉옷 하나 있으면 좋아요.");
    expect(n.body.split(/(?<=[.!?])\s/).length).toBeGreaterThanOrEqual(2);
    expect(n.stats[3]).toMatchObject({ value: "비", sub: "확률 80%" });
  });

  it("강수확률 30~59%면 작은 우산", () => {
    const n = buildNarrative([w(5, 5, { pop: 40 })], [null], D)!;
    expect(n.body).toContain("비 올 확률이 40%라 작은 우산 하나 챙기세요. 아직 쌀쌀하니 겉옷 꼭 챙기세요.");
    expect(n.body.split(/(?<=[.!?])\s/).length).toBeGreaterThanOrEqual(2);
    expect(n.stats[3]).toMatchObject({ value: "40%", sub: "확률" });
    expect(n.stats[1]).toMatchObject({ value: "–", sub: "기록 없음" });
  });

  it("일교차가 8도 이상이면 아침 → 저녁", () => {
    const n = buildNarrative([w(3), w(14)], [null, null], D)!;
    expect(n.body).toContain("아침저녁 차이가 11도라 벗기 쉽게 겹쳐 입으세요.");
    expect(n.body.split(/(?<=[.!?])\s/).length).toBeGreaterThanOrEqual(2);
    expect(n.stats[0]).toMatchObject({ label: "아침 → 저녁", value: "3° → 14°" });
    expect(n.feelsDiff).toBeNull();
    expect(n.headline).toMatch(/^오늘은/);
  });

  it("더운 날은 가장 더운 체감 하나만", () => {
    const n = buildNarrative([w(29, 31), w(27, 28)], [w(26, 27), w(24, 25)], D)!;
    expect(n.headline).toBe("어제보다 체감 4도 더 더워요 🥵");
    expect(n.body).toContain("최대한 시원하게 입으세요.");
    expect(n.body.split(/(?<=[.!?])\s/).length).toBeGreaterThanOrEqual(2);
    expect(n.stats[0]).toMatchObject({ label: "오늘 오전", value: "31°" });
    expect(n.stats[1]).toMatchObject({ value: "27°", sub: "체감 · 기온 26°" });
    expect(n.tone).toBe("hot");
  });

  it("색 톤은 실제 체감 기준", () => {
    expect(toneOf(-6, 0)).toBe("freezing");
    expect(toneOf(10, 14)).toBe("cool");
    expect(toneOf(18, 21)).toBe("mild");
  });

  it("예보가 없으면 null", () => expect(buildNarrative([null, null], [null, null], D)).toBeNull());
});

describe("기준 시각 라벨 · 미세먼지", () => {
  it("timeLabel 이 있으면 '오늘 07:30 / 어제 07:30' 으로, 나쁨이면 마스크 한 줄", () => {
    const w = (feels: number, temp = feels) =>
      ({ window: "07:30-08:30", hours: [7, 8], temp, feels, wind: 2, pty: 0, pop: 0, pcp: 0, sno: 0 }) as WindowSummary;
    const n = buildNarrative([w(-10, -9)], [w(-7, -6)], "2026-12-25", {
      timeLabel: "07:30",
      air: { pm25: 48, grade: "bad", sido: "서울", dataTime: null },
    })!;
    expect(n.stats[0]).toMatchObject({ label: "오늘 07:30", value: "-10°", sub: "체감 · 기온 -9°" });
    expect(n.stats[1]).toMatchObject({ label: "어제 07:30", value: "-7°", sub: "체감 · 기온 -6°" });
    expect(n.headline).toContain("어제보다 체감 3도 더 추워요");
    expect(n.body).toContain("어제 07:30엔 체감 -7°C");
    expect(n.body).toContain("초미세먼지가 나쁨이라 마스크를 챙기세요.");
    expect(n.keyLine).toBe("오늘 07:30 체감 -10°C, 기온 -9°C.");
  });
});

describe("3층 헤더: 결론 · 비교 숫자 · 특이사항 배지", () => {
  const w = (feels: number, extra: Partial<WindowSummary> = {}) =>
    ({ window: "07:30-08:30", hours: [7, 8], temp: feels, feels, wind: 2, pty: 0, pop: 0, pcp: 0, sno: 0, ...extra }) as WindowSummary;
  it("결론은 비교 시각을 넣어 한 줄, 숫자는 체감 어제 → 오늘", () => {
    const n = buildNarrative([w(-10)], [w(-1)], "2026-12-25", { timeLabel: "07:30" })!;
    expect(n.conclusion).toBe("어제 07:30보다 9°C 더 추워요 🥶");
    expect(n.compare).toEqual({ points: [{ label: "07:30", today: -10, yesterday: -1 }] });
  });
  it("평범한 날은 배지가 없다", () => {
    expect(buildNarrative([w(5)], [w(4)], "2026-12-25", { timeLabel: "07:30" })!.badges).toEqual([]);
  });
  it("바람·강수 30%·일교차·미세먼지만 배지로", () => {
    const n = buildNarrative([w(5, { wind: 8, pop: 30 })], [w(4)], "2026-12-25", {
      timeLabel: "07:30",
      dayGap: 9,
      air: { pm25: 50, grade: "bad", sido: "서울", dataTime: null },
    })!;
    expect(n.badges.map((b) => `${b.icon} ${b.text}`)).toEqual(["💨 바람 셈", "☂️ 비·눈 30%", "↕ 일교차 9°", "😷 초미세 나쁨"]);
  });
});

describe("하루 흐름 결론 (오전 + 오후·저녁 급변)", () => {
  const at = (h: number, feels: number, extra: Partial<WindowSummary> = {}) =>
    ({ window: `${h}:00-${h}:59`, hours: [h], temp: feels, feels, wind: 1, pty: 0, pop: 0, pcp: 0, sno: 0, ...extra }) as WindowSummary;
  it("오전은 비슷하고 저녁에 급락 → '오전은 어제와 비슷, 저녁엔 N°C 뚝'", () => {
    const n = buildNarrative([at(8, 0), at(13, -2), at(18, -10)], [at(8, 1), at(13, 2), at(18, -1)], D)!;
    expect(n.conclusion).toBe("오전은 어제와 비슷, 저녁엔 10°C 뚝 떨어져요 🥶");
    expect(n.compare.points).toEqual([
      { label: "오전", today: 0, yesterday: 1 },
      { label: "저녁", today: -10, yesterday: -1 },
    ]);
    expect(n.body).toContain("어제 저녁엔 체감 -1°C");
  });
  it("오전부터 크게 다르면 '어제보다 N°C 더 추워요'", () => {
    const n = buildNarrative([at(8, -6), at(13, -3), at(18, -8)], [at(8, 0), at(13, 3), at(18, -2)], D)!;
    expect(n.conclusion).toMatch(/^어제보다 6°C 더 추워요/);
  });
  it("오전이 포근하고 저녁에 더 떨어지면 함께 알려 준다", () => {
    const n = buildNarrative([at(8, -6), at(13, -3), at(18, -12)], [at(8, 0), at(13, 3), at(18, -2)], D)!;
    expect(n.conclusion).toBe("어제보다 6°C 더 추워요, 저녁엔 더 떨어져요 🥶");
  });
  it("하루 내내 비슷하면 '어제와 체감이 비슷해요'", () => {
    const n = buildNarrative([at(8, 3), at(13, 5), at(18, 1)], [at(8, 4), at(13, 5), at(18, 2)], D)!;
    expect(n.conclusion).toMatch(/^어제와 체감이 비슷해요/);
  });
});
