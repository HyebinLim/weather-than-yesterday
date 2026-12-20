import { describe, expect, it } from "vitest";
import { buildNarrative, toneOf } from "@/lib/weather/narrative";
import type { WindowSummary } from "@/lib/weather/summary";

const w = (temp: number, feels = temp, extra: Partial<WindowSummary> = {}): WindowSummary => ({
  window: "07:30-08:30", hours: [7, 8], temp, feels, wind: 1, pty: 0, pop: 0, pcp: 0, sno: 0, ...extra,
});
const D = "2026-12-20";

describe("문장 브리핑", () => {
  it("오늘 실제 데이터 예시: 어제보다 덜 추움", () => {
    const n = buildNarrative([w(-5, -5), w(2, 1)], [w(-4, -9), w(-1, -3)], D)!;
    expect(n.headline).toBe("어제보다 4도 덜 추워요 🙂");
    expect(n.body).toContain("-5°C에서 2°C 사이예요");
    expect(n.body).toContain("체감 -9°C");
    expect(n.body).toContain("한결 낫지만, 단단히 껴입고 나가세요");
    expect(n.facts).toBe("기온 -5° ~ 2° · 체감 -5° ~ 1° · 바람 약함 · 강수 없음");
    expect(n.tone).toBe("freezing");
  });

  it("더 춥고 바람이 세면 헤드라인에 함께 말한다", () => {
    const n = buildNarrative([w(0, -8, { wind: 8 })], [w(3, 1)], D)!;
    expect(n.headline).toBe("어제보다 9도 더 추워요, 바람까지 세요 💨");
    expect(n.body).toContain("바람이 강해서 체감은 -8°C까지");
  });

  it("비 소식은 언제인지 말하고 우산을 챙기라고 한다", () => {
    const n = buildNarrative([w(14), w(12, 12, { pty: 1, pop: 80 })], [w(14), w(12)], D)!;
    expect(n.headline).toMatch(/^어제(랑|와) (비슷한|거의 같은) 날씨예요 ☔$/);
    expect(n.body).toContain("저녁에 비 소식이 있어요");
    expect(n.facts).toContain("· 비");
  });

  it("아침저녁 체감 차가 8도 이상이면 겹쳐 입기를 권한다", () => {
    const n = buildNarrative([w(3), w(14)], [null, null], D)!;
    expect(n.body).toContain("기온 차가 11도나");
    expect(n.feelsDiff).toBeNull();
    expect(n.headline).toMatch(/^오늘은/);
  });

  it("더운 날", () => {
    const n = buildNarrative([w(29, 31), w(27, 28)], [w(26, 27), w(24, 25)], D)!;
    expect(n.headline).toBe("어제보다 4도 더 더워요 🥵");
    expect(n.tone).toBe("hot");
  });

  it("색 톤은 실제 체감 기준", () => {
    expect(toneOf(-6, 0)).toBe("freezing");
    expect(toneOf(10, 14)).toBe("cool");
    expect(toneOf(18, 21)).toBe("mild");
  });

  it("예보가 없으면 null", () => expect(buildNarrative([null, null], [null, null], D)).toBeNull());
});
