import { describe, expect, it } from "vitest";
import { recommendOutfit, type EngineProfile } from "@/lib/recommend/engine";
import type { WindowSummary } from "@/lib/weather/summary";

const win = (feels: number, extra: Partial<WindowSummary> = {}): WindowSummary => ({
  window: "07:30-08:30", hours: [7, 8], temp: feels, feels, wind: 2, pty: 0, pop: 0, pcp: 0, sno: 0, ...extra,
});
const profile = (p: Partial<EngineProfile> = {}): EngineProfile => ({
  cold_sensitivity: "normal",
  styles: ["office"],
  owned_outers: ["cardigan", "jacket_trench", "wool_coat", "long_padding", "fleece"],
  temp_offset: 0,
  excluded_items: [],
  ...p,
});

describe("추천 엔진", () => {
  it("한파에는 롱패딩 + 목도리/장갑", () => {
    const r = recommendOutfit([win(-8), win(-6)], profile())!;
    expect(r.outer?.id).toBe("long_padding");
    expect(r.extras.map((e) => e.id)).toEqual(expect.arrayContaining(["extra_scarf", "extra_gloves"]));
  });

  it("보유하지 않은 아우터는 추천하지 않는다", () => {
    const r = recommendOutfit([win(-8)], profile({ owned_outers: ["wool_coat", "cardigan"] }))!;
    expect(r.outer?.id).toBe("wool_coat");
    expect(r.outer?.reason).toContain("한 겹 더");
  });

  it("추위 많이 탐(-2) + 학습 보정이 기준 온도에 반영된다", () => {
    const r = recommendOutfit([win(12)], profile({ cold_sensitivity: "cold", temp_offset: -1 }))!;
    expect(r.effectiveTemp).toBe(9);
    expect(r.personalOffset).toBe(-3);
  });

  it("'나 이거 없어'로 뺀 아이템은 다시 나오지 않는다", () => {
    const first = recommendOutfit([win(15)], profile())!;
    const again = recommendOutfit([win(15)], profile({ excluded_items: [first.top!.id, first.bottom!.id] }))!;
    expect(again.top?.id).not.toBe(first.top!.id);
    expect(again.bottom?.id).not.toBe(first.bottom!.id);
  });

  it("비 예보 → 방수 신발 + 어두운 하의 + 우산", () => {
    const r = recommendOutfit([win(14, { pty: 1, pop: 80 })], profile())!;
    expect(r.flags.rain).toBe(true);
    expect(r.shoes?.id).toMatch(/waterproof|rain_boots/);
    expect(r.bottom?.name).toContain("어두운 색");
    expect(r.extras.map((e) => e.id)).toContain("extra_umbrella");
  });

  it("눈 예보 → 미끄럼 방지 방수 부츠", () => {
    const r = recommendOutfit([win(-2, { pty: 3, pop: 80, sno: 1 })], profile())!;
    expect(r.shoes?.id).toBe("shoes_waterproof_boots");
  });

  it("강풍 → 방풍 아우터 우선 (플리스보다 자켓)", () => {
    const calm = recommendOutfit([win(11)], profile({ owned_outers: ["fleece", "jacket_trench"] }))!;
    const windy = recommendOutfit([win(11, { wind: 9 })], profile({ owned_outers: ["fleece", "jacket_trench"] }))!;
    expect(windy.flags.windy).toBe(true);
    expect(windy.outer?.id).toBe("jacket_trench");
    expect(calm.outer).not.toBeNull();
  });

  it("출퇴근 체감 차 8°C 이상 → 레이어링", () => {
    const r = recommendOutfit([win(2), win(12)], profile())!;
    expect(r.layering).toBe(true);
    expect(r.notes.join()).toContain("레이어링");
  });

  it("더운 날엔 아우터 없음", () => {
    const r = recommendOutfit([win(28), win(26)], profile({ styles: ["casual"] }))!;
    expect(r.outer).toBeNull();
    expect(r.top?.id).toBe("top_tee");
  });

  it("바깥에 있는 시간: 오래 있을수록 더 춥게, 잠깐이면 덜 춥게, 더운 날 오래 있으면 더 덥게", () => {
    const t = (outdoor_time: EngineProfile["outdoor_time"], f: number) =>
      recommendOutfit([win(f)], profile({ outdoor_time }))!.effectiveTemp;
    expect([t("10m", 10), t("30m", 10), t("1h", 10), t("3h", 10)]).toEqual([12, 10, 9, 8]);
    expect([t("10m", 28), t("1h", 28), t("3h", 28)]).toEqual([28, 29, 30]);
    expect(t(undefined, 10)).toBe(10);
  });

  it("입은 옷 학습: 자주 입은 옷이 비슷한 후보보다 먼저", () => {
    expect(recommendOutfit([win(-5)], profile())!.top?.id).toBe("top_knit");
    const r = recommendOutfit([win(-5)], profile({ item_stats: { top_turtleneck: { n: 5, shift: 0 } } }))!;
    expect(r.top?.id).toBe("top_turtleneck");
  });

  it("입은 옷 학습: 자주 입어도 온도에 안 맞으면 고르지 않는다", () => {
    const r = recommendOutfit([win(-5)], profile({ item_stats: { top_tee: { n: 50, shift: 0 } } }))!;
    expect(r.top?.id).not.toBe("top_tee");
  });

  it("입은 옷 학습: 내 울코트가 얇은 편이면(+3°) 2°C에선 더 따뜻한 걸", () => {
    expect(recommendOutfit([win(2)], profile())!.outer?.id).toBe("wool_coat");
    const r = recommendOutfit([win(2)], profile({ item_stats: { wool_coat: { n: 3, shift: 3 } } }))!;
    expect(r.outer?.id).toBe("long_padding");
    const r2 = recommendOutfit([win(5)], profile({ item_stats: { wool_coat: { n: 3, shift: 3 } } }))!;
    expect(r2.outer).toMatchObject({ id: "wool_coat", reason: expect.stringContaining("얇은 편") });
  });

  it("데이터가 없으면 null", () => expect(recommendOutfit([null, null], profile())).toBeNull());
});
