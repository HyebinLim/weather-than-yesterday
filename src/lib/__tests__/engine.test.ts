import { describe, expect, it } from "vitest";
import { learnedStyles, recommendOutfit, type EngineProfile } from "@/lib/recommend/engine";
import { BUILTIN_CATALOG } from "@/lib/recommend/catalog";
import type { WindowSummary } from "@/lib/weather/summary";

const win = (feels: number, extra: Partial<WindowSummary> = {}): WindowSummary => ({
  window: "07:30-08:30", hours: [7, 8], temp: feels, feels, wind: 2, pty: 0, pop: 0, pcp: 0, sno: 0, ...extra,
});
const profile = (p: Partial<EngineProfile> = {}): EngineProfile => ({
  cold_sensitivity: "normal",
  styles: ["office"],
  temp_offset: 0,
  excluded_items: [],
  ...p,
});

describe("추천 엔진", () => {
  it("한파에는 롱패딩 + 목도리/장갑", () => {
    const r = recommendOutfit([win(-8), win(-6)], profile())!;
    expect(BUILTIN_CATALOG.byId[r.outer!.id].range[0]).toBeLessThanOrEqual(-8);
    expect(r.extras.map((e) => e.id)).toEqual(expect.arrayContaining(["extra_scarf", "extra_gloves"]));
  });

  it("아우터는 등록 없이 전체에서: 자주 입은 아우터가 우선, '나 이거 없어'로 뺀 건 제외", () => {
    const first = recommendOutfit([win(2)], profile())!.outer!.id;
    expect(first).not.toBe("wool_coat");
    const worn = recommendOutfit([win(2)], profile({ item_stats: { wool_coat: { n: 5, shift: 0 } } }))!;
    expect(worn.outer?.id).toBe("wool_coat");
    const ex = recommendOutfit([win(2)], profile({ excluded_items: [first] }))!;
    expect(ex.outer?.id).not.toBe(first);
    // 예전에 등록한 아우터가 남아 있어도 더는 거르지 않는다
    expect(recommendOutfit([win(2)], profile({ owned_outers: ["cardigan"] }))!.outer?.id).toBe(first);
  });

  it("오늘은 다른 걸로: 고른 옷으로 고정되고, 대안엔 지금 옷·뺀 옷이 없다", () => {
    const r = recommendOutfit([win(5)], profile(), { seed: "2026-12-21" })!;
    for (const slot of ["outer", "top", "bottom", "shoes"] as const) {
      const alts = r.alternatives?.[slot] ?? [];
      expect(alts.length).toBeGreaterThan(0);
      expect(alts.map((a) => a.id)).not.toContain(r[slot]!.id);
    }
    const alt = r.alternatives!.shoes![0].id;
    const r2 = recommendOutfit([win(5)], profile(), { seed: "2026-12-21", picks: { shoes: alt } })!;
    expect(r2.shoes).toMatchObject({ id: alt, reason: "오늘 직접 고른 옷" });
    expect(r2.top!.id).toBe(r.top!.id); // 다른 칸은 그대로
    // 뺀 옷은 골라도 무시
    const r3 = recommendOutfit([win(5)], profile({ excluded_items: [alt] }), { picks: { shoes: alt } })!;
    expect(r3.shoes!.id).not.toBe(alt);
    expect(r3.alternatives!.shoes!.map((a) => a.id)).not.toContain(alt);
  });

  it("치마를 고르면 스타킹이 붙고, 원피스를 고르면 하의가 빠진다", () => {
    const skirt = recommendOutfit([win(5)], profile({ skirt_ok: true }), { picks: { bottom: "skirt_wool" } })!;
    expect(skirt.bottom!.id).toBe("skirt_wool");
    expect(skirt.legwear).not.toBeNull();
    const dress = recommendOutfit([win(5)], profile({ skirt_ok: true }), { picks: { top: "op_knit" } })!;
    expect(dress.top!.id).toBe("op_knit");
    expect(dress.bottom).toBeNull();
    expect(dress.legwear).not.toBeNull();
  });

  it("자주 건너뛴 옷은 뒤로 밀리고, 입으면 다시 올라온다", () => {
    const first = recommendOutfit([win(5)], profile())!.shoes!.id;
    const skipped = recommendOutfit([win(5)], profile({ item_stats: { [first]: { n: 0, shift: 0, skip: 3 } } }))!;
    expect(skipped.shoes!.id).not.toBe(first);
    const wornAgain = recommendOutfit([win(5)], profile({ item_stats: { [first]: { n: 6, shift: 0, skip: 3 } } }))!;
    expect(wornAgain.shoes!.id).toBe(first);
  });

  it("바꾸기 학습: 비슷한 체감에 롱패딩 대신 울코트를 고른 적이 쌓이면 그 구간에선 울코트", () => {
    const p = { outdoor_time: "10m" as const };
    expect(recommendOutfit([win(-3)], profile(p))!.outer?.id).not.toBe("wool_coat");
    const once = recommendOutfit([win(-3)], profile({ ...p, item_stats: { wool_coat: { n: 0, shift: 0, pt: [-3] } } }))!;
    expect(once.outer?.id).not.toBe("wool_coat"); // 한 번으론 경계를 옮기지 않는다
    const r = recommendOutfit([win(-3)], profile({ ...p, item_stats: { wool_coat: { n: 0, shift: 0, pt: [-3, -2, -4] } } }))!;
    expect(r.outer?.id).toBe("wool_coat");
    expect(r.outer?.reason).toContain("비슷한 날 직접 고른 옷");
    // 다른 체감 구간(-15°)에는 영향 없음
    expect(recommendOutfit([win(-15)], profile({ ...p, item_stats: { wool_coat: { n: 0, shift: 0, pt: [-3, -2, -4] } } }))!.outer?.id).not.toBe("wool_coat");
  });

  it("강수확률 30%↑ → 어그 대신 방수 신발 + 안내 한 줄", () => {
    const dry = recommendOutfit([win(-10)], profile())!;
    const r = recommendOutfit([win(-10, { pop: 40 })], profile())!;
    expect(BUILTIN_CATALOG.byId[r.shoes!.id].waterproof).toBe(true);
    expect(r.shoes!.id).not.toBe("shoes_winter_boots");
    expect(r.notes.join(" ")).toContain("어그·스웨이드 대신 방수 신발");
    expect(dry.notes.join(" ")).not.toContain("방수 신발");
  });

  it("강풍이면 같은 기온에서 코트 대신 한 단계 따뜻한 방풍 아우터", () => {
    const p = { outdoor_time: "10m" as const };
    const calm = recommendOutfit([win(3)], profile(p))!;
    const windy = recommendOutfit([win(3, { wind: 9 })], profile(p))!;
    const o = BUILTIN_CATALOG.byId[windy.outer!.id];
    expect(o.windproof).toBe(true);
    expect(o.range[0]).toBeLessThan(BUILTIN_CATALOG.byId[calm.outer!.id].range[0] + 0.01);
  });

  it("대중교통이면 두꺼운 단일 이너 대신 중간 두께 이너 + 겉옷", () => {
    const car = recommendOutfit([win(2)], profile({ outdoor_time: "10m" }))!;
    const bus = recommendOutfit([win(2)], profile({ outdoor_time: "30m" }))!;
    expect(BUILTIN_CATALOG.byId[bus.top!.id].range[1]).toBeGreaterThan(BUILTIN_CATALOG.byId[car.top!.id].range[1] - 0.01);
    expect(BUILTIN_CATALOG.byId[bus.top!.id].range[1]).toBeGreaterThan(9);
    expect(bus.outer).not.toBeNull();
    expect(bus.notes.join(" ")).toContain("겉옷을 벗기 쉽게");
  });

  it("세부 피드백: 손발·목이 시린 편이면 장갑·목도리를 더 일찍, 실내가 더운 편이면 이너 얇게", () => {
    const base = recommendOutfit([win(3)], profile())!;
    expect(base.extras.map((e) => e.id)).not.toContain("extra_gloves");
    const ext = recommendOutfit([win(3)], profile({ comfort: { extremities: 2 } }))!;
    expect(ext.extras.map((e) => e.id)).toEqual(expect.arrayContaining(["extra_gloves", "extra_scarf"]));
    expect(ext.extras.find((e) => e.id === "extra_gloves")?.reason).toBe("손발·목이 시린 편이라 일찍");
    expect(ext.effectiveTemp).toBe(base.effectiveTemp); // 전체 보정은 그대로
    const hot = recommendOutfit([win(0)], profile({ outdoor_time: "10m", comfort: { indoor_hot: 2 } }))!;
    const plain = recommendOutfit([win(0)], profile({ outdoor_time: "10m" }))!;
    expect(BUILTIN_CATALOG.byId[hot.top!.id].range[1]).toBeGreaterThan(BUILTIN_CATALOG.byId[plain.top!.id].range[1]);
    expect(hot.notes.join(" ")).toContain("이너는 얇게");
  });

  it("하루 전체 기준: 저녁 급락이면 겉옷·소품은 저녁, 이너는 낮 기준 + 근거 한 줄", () => {
    const am = { ...win(0), window: "07:30-08:30", hours: [7, 8] };
    const pm = { ...win(-2), window: "12:00-17:59", hours: [12, 13, 14, 15, 16, 17] };
    const night = { ...win(-10, { wind: 8 }), window: "18:00-21:59", hours: [18, 19, 20, 21] };
    const r = recommendOutfit([am, pm, night], profile({ outdoor_time: "10m" }))!;
    const only = recommendOutfit([am], profile({ outdoor_time: "10m" }))!;
    expect(r.basisLine).toBe("저녁 -10°C 급락 기준으로 골랐어요");
    expect(r.layering).toBe(true);
    expect(r.flags.windy).toBe(true);
    expect(BUILTIN_CATALOG.byId[r.outer!.id].range[0]).toBeLessThan(BUILTIN_CATALOG.byId[only.outer!.id].range[0]);
    expect(r.extras.map((e) => e.id)).toContain("extra_gloves");
    expect(BUILTIN_CATALOG.byId[r.top!.id].range[1]).toBeGreaterThan(8); // 두꺼운 단일 이너 X
    expect(only.basisLine).toBe("오전 0°C 기준으로 골랐어요");
  });

  it("오늘 직접 챙긴 것: 제안은 ✓, 없던 건 추가(바지 안 니삭스), 오늘만 뺀 건 숨김", () => {
    const today = { extra_hot_pack: "add", leg_knee_socks: "add", extra_scarf: "remove", extra_sunscreen: "add" } as const;
    const r = recommendOutfit([win(-3)], profile(), { todayItems: today })!;
    expect(r.bottom).not.toBeNull();
    expect(r.legwear).toMatchObject({ id: "leg_knee_socks", checked: true, reason: "직접 추가 · 바지 안에" });
    expect(r.extras.map((e) => e.id)).not.toContain("extra_scarf");
    expect(r.extras.filter((e) => e.checked).map((e) => e.id).sort()).toEqual(["extra_hot_pack", "extra_sunscreen"]);
    expect(r.extras[0].checked).toBe(true); // 챙긴 건 맨 앞
  });

  it("항목 자체를 오늘만 뺄 수 있다 (양말·스타킹 줄, 아우터 줄), 직접 추가하면 다시 생긴다", () => {
    const skirt = profile({ skirt_ok: true, item_stats: { leg_black_tights_thick: { n: 2, shift: 0 } } });
    const off = recommendOutfit([win(-5)], skirt, { todayItems: { "slot:legwear": "remove", "slot:outer": "remove" } })!;
    expect(off.legwear).toBeNull();
    expect(off.outer).toBeNull();
    expect(off.removedSlots).toEqual(["outer", "legwear"]);
    const back = recommendOutfit([win(-5)], skirt, { todayItems: { "slot:legwear": "remove", leg_knee_socks: "add" } })!;
    expect(back.legwear?.id).toBe("leg_knee_socks");
    expect(recommendOutfit([win(27)], profile())!.legwear).toBeNull(); // 여름엔 줄 자체가 없다
  });

    it("어떤 항목이든 오늘만 넣고 뺄 수 있다 (여름에 가디건 넣기, 신발 빼기)", () => {
    const r = recommendOutfit([win(27)], profile(), { todayItems: { cardigan: "add", "slot:shoes": "remove", "slot:bottom": "remove" } })!;
    expect(r.outer).toMatchObject({ id: "cardigan", checked: true, reason: "직접 추가" });
    expect(r.shoes).toBeNull();
    expect(r.bottom).toBeNull();
    expect(r.top).not.toBeNull();
  });

    it("자주 챙긴 건 더 일찍, 바지 안에 자주 신는 양말은 추운 날 먼저", () => {
    expect(recommendOutfit([win(-7)], profile())!.extras.map((e) => e.id)).not.toContain("extra_hot_pack");
    const r = recommendOutfit([win(-7)], profile({ item_stats: { extra_hot_pack: { n: 3, shift: 0 }, leg_black_tights_thick: { n: 2, shift: 0 } } }))!;
    expect(r.extras.find((e) => e.id === "extra_hot_pack")?.reason).toBe("자주 챙기셔서");
    expect(r.legwear).toMatchObject({ id: "leg_black_tights_thick", reason: "자주 바지 안에 신어서" });
  });

  it("초미세먼지 나쁨 이상이면 챙길 것에 마스크, 보통이거나 뺐으면 없음", () => {
    const bad = { pm25: 50, grade: "bad" as const, sido: "서울", dataTime: null };
    const r = recommendOutfit([win(5)], profile(), { air: bad })!;
    expect(r.extras.find((e) => e.id === "extra_mask")?.reason).toBe("초미세먼지 나쁨");
    expect(recommendOutfit([win(5)], profile(), { air: { ...bad, pm25: 20, grade: "normal" } })!.extras.map((e) => e.id)).not.toContain("extra_mask");
    expect(recommendOutfit([win(5)], profile({ excluded_items: ["extra_mask"] }), { air: bad })!.extras.map((e) => e.id)).not.toContain("extra_mask");
  });

  it("추천 기준 시간대의 실제 체감과 바깥 시간 보정을 알려 준다", () => {
    const r = recommendOutfit([win(4), { ...win(-2), window: "18:00-18:30" }], profile({ cold_sensitivity: "cold", outdoor_time: "1h" }))!;
    expect(r).toMatchObject({ baseFeels: -2, baseWindow: "18:00-18:30", personalOffset: -2, outdoorAdj: -1, effectiveTemp: -5 });
  });

  it("스타일은 입은 옷에서 배운다: 기록이 적으면 기본(출근·캐주얼), 운동복을 자주 입으면 스포티", () => {
    expect(learnedStyles({}, BUILTIN_CATALOG)).toBeNull();
    expect(learnedStyles({ bottom_training: { n: 2, shift: 0 } }, BUILTIN_CATALOG)).toBeNull();
    const sporty = { bottom_training: { n: 4, shift: 0 }, top_training: { n: 4, shift: 0 } };
    expect(learnedStyles(sporty, BUILTIN_CATALOG)).toContain("sporty");
    const office = { bottom_slacks: { n: 6, shift: 0 }, shoes_loafer: { n: 6, shift: 0 } };
    expect(learnedStyles(office, BUILTIN_CATALOG)).not.toContain("sporty");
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
    const calm = recommendOutfit([win(11)], profile())!;
    const windy = recommendOutfit([win(11, { wind: 9 })], profile())!;
    expect(windy.flags.windy).toBe(true);
    expect(BUILTIN_CATALOG.byId[windy.outer!.id].windproof).toBe(true);
    expect(calm.outer).not.toBeNull();
  });

  it("오전·저녁 체감 차 8°C 이상 → 레이어링", () => {
    const r = recommendOutfit([win(2), win(12)], profile())!;
    expect(r.layering).toBe(true);
    expect(r.notes.join()).toContain("이너는 낮 기준");
  });

  it("더운 날엔 아우터 없음", () => {
    const r = recommendOutfit([win(28), win(26)], profile({ styles: ["casual"] }))!;
    expect(r.outer).toBeNull();
    expect(["top_tee", "top_polo", "top_sleeveless", "top_short_blouse"]).toContain(r.top?.id);
    expect(r.top?.slot).toBe("top");
  });

  it("바깥에 있는 시간: 오래 있을수록 더 춥게, 잠깐이면 덜 춥게, 더운 날 오래 있으면 더 덥게", () => {
    const t = (outdoor_time: EngineProfile["outdoor_time"], f: number) =>
      recommendOutfit([win(f)], profile({ outdoor_time }))!.effectiveTemp;
    expect([t("10m", 10), t("30m", 10), t("1h", 10), t("3h", 10)]).toEqual([12, 10, 9, 8]);
    expect([t("10m", 28), t("1h", 28), t("3h", 28)]).toEqual([28, 29, 30]);
    expect(t(undefined, 10)).toBe(10);
  });

  it("입은 옷 학습: 자주 입은 옷이 비슷한 후보보다 먼저", () => {
    const car = { outdoor_time: "10m" as const };
    expect(recommendOutfit([win(-5)], profile(car))!.top?.id).not.toBe("top_turtleneck");
    const r = recommendOutfit([win(-5)], profile({ ...car, item_stats: { top_turtleneck: { n: 5, shift: 0 } } }))!;
    expect(r.top?.id).toBe("top_turtleneck");
  });

  it("입은 옷 학습: 자주 입어도 온도에 안 맞으면 고르지 않는다", () => {
    const r = recommendOutfit([win(-5)], profile({ item_stats: { top_tee: { n: 50, shift: 0 } } }))!;
    expect(r.top?.id).not.toBe("top_tee");
  });

  it("입은 옷 학습: 내 울코트가 얇은 편이면(+3°) 2°C에선 더 따뜻한 걸", () => {
    const r = recommendOutfit([win(2)], profile({ item_stats: { wool_coat: { n: 3, shift: 3 } } }))!;
    expect(r.outer?.id).not.toBe("wool_coat");
    expect(BUILTIN_CATALOG.byId[r.outer!.id].range[0]).toBeLessThan(0);
    const r2 = recommendOutfit([win(5)], profile({ item_stats: { wool_coat: { n: 3, shift: 3 } } }))!;
    expect(r2.outer).toMatchObject({ id: "wool_coat", reason: expect.stringContaining("얇은 편") });
  });

  it("원피스·치마는 '원피스·치마도 입어요'를 켠 사람에게만", () => {
    for (const t of [-8, 2, 12, 18, 28]) {
      const r = recommendOutfit([win(t)], profile({ styles: ["casual"] }), { seed: "2026-12-20" })!;
      expect(r.top?.slot).toBe("top");
      expect(r.bottom?.id.startsWith("skirt_")).toBe(false);
      expect(r.legwear ?? null).toBeNull();
    }
  });

  it("치마·원피스엔 날씨에 맞는 스타킹: 추우면 기모, 선선하면 얇은 것, 더우면 맨다리", () => {
    const leg = (t: number) => {
      // 여러 날짜 중 치마·원피스가 나온 날의 스타킹을 모은다
      const out = new Set<string>();
      for (let d = 1; d <= 30; d++) {
        const r = recommendOutfit([win(t)], profile({ styles: ["office", "casual"], skirt_ok: true }), {
          seed: `2026-11-${String(d).padStart(2, "0")}`,
        })!;
        const skirt = r.top?.slot === "onepiece" || r.bottom?.id.startsWith("skirt_");
        if (skirt) out.add(r.legwear?.id ?? "bare");
      }
      return [...out];
    };
    expect(leg(-3).every((id) => id.includes("fleece"))).toBe(true);
    expect(leg(-3).length).toBeGreaterThan(0);
    expect(leg(16).every((id) => ["leg_nude", "leg_black_sheer", "leg_knee_socks", "leg_patterned"].includes(id))).toBe(true);
    expect(leg(28)).toEqual(["bare"]);
  });

  it("다양하게: 날짜가 바뀌면 비슷한 후보끼리 돌아가며, 같은 날엔 같은 추천", () => {
    const pick = (seed: string) => {
      const r = recommendOutfit([win(15)], profile({ styles: ["casual", "office"], skirt_ok: true }), { seed })!;
      return [r.outer?.id, r.top?.id, r.bottom?.id, r.shoes?.id].join("/");
    };
    expect(pick("2026-12-20")).toBe(pick("2026-12-20"));
    const days = new Set(Array.from({ length: 14 }, (_, i) => pick(`2026-12-${String(i + 1).padStart(2, "0")}`)));
    expect(days.size).toBeGreaterThan(3);
  });

  it("데이터가 없으면 null", () => expect(recommendOutfit([null, null], profile())).toBeNull());
});
