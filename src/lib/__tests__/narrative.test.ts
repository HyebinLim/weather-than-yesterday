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
    expect(n.headline).toBe("어제보다 4도 덜 추워요 🙂");
    expect(n.body).toContain("단단히 껴입고 나가세요.");
    expect(n.body.split(/(?<=[.!?])\s/).length).toBeGreaterThanOrEqual(2);
    expect(n.keyLine).toBe("가장 추울 때 체감 -5°C.");
    expect(n.stats.map((x) => [x.label, x.value, x.sub])).toEqual([
      ["가장 추울 때", "-5°", "체감"],
      ["어제 이맘때", "-9°", "오늘 +4°"],
      ["바람", "약함", "어제랑 비슷"],
      ["비·눈", "없음", undefined],
    ]);
    expect(n.tone).toBe("freezing");
  });

  it("바람이 세면 헤드라인과 본문에 한 번씩", () => {
    const n = buildNarrative([w(0, -8, { wind: 8 })], [w(3, 1)], D)!;
    expect(n.headline).toBe("어제보다 9도 더 추워요, 바람까지 세요 💨");
    expect(n.body).toContain("바람이 세서 숫자보다 더 춥게 느껴져요. 단단히 껴입고 나가세요.");
    expect(n.body.split(/(?<=[.!?])\s/).length).toBeGreaterThanOrEqual(2);
    expect(n.stats[2]).toMatchObject({ value: "강함", sub: "어제보다 셈" });
  });

  it("비 소식이 있으면 우산", () => {
    const n = buildNarrative([w(14), w(12, 12, { pty: 1, pop: 80 })], [w(14), w(12)], D)!;
    expect(n.headline).toMatch(/^어제(랑|와) (비슷한|거의 같은) 날씨예요 ☔$/);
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
    expect(n.headline).toBe("어제보다 4도 더 더워요 🥵");
    expect(n.body).toContain("최대한 시원하게 입으세요.");
    expect(n.body.split(/(?<=[.!?])\s/).length).toBeGreaterThanOrEqual(2);
    expect(n.stats[0]).toMatchObject({ label: "가장 더울 때", value: "31°" });
    expect(n.stats[1]).toMatchObject({ value: "27°", sub: "오늘 +4°" });
    expect(n.tone).toBe("hot");
  });

  it("색 톤은 실제 체감 기준", () => {
    expect(toneOf(-6, 0)).toBe("freezing");
    expect(toneOf(10, 14)).toBe("cool");
    expect(toneOf(18, 21)).toBe("mild");
  });

  it("예보가 없으면 null", () => expect(buildNarrative([null, null], [null, null], D)).toBeNull());
});
