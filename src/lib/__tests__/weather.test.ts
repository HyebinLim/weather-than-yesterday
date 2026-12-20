import { describe, expect, it } from "vitest";
import { kstDate, windowHours } from "@/lib/time";
import { feelsLike } from "@/lib/weather/feelsLike";
import { latLonToGrid } from "@/lib/weather/grid";
import { asosItemsToHourly, latestBase, parseAmount, vilageItemsToHourly, type VilageItem } from "@/lib/weather/kma";
import { nearestStation } from "@/lib/weather/stations";
import { compareBriefing, summarizeWindow } from "@/lib/weather/summary";
import type { HourlyWeather } from "@/lib/types";

describe("격자 변환", () => {
  it("서울시청 → (60, 127)", () => expect(latLonToGrid(37.5665, 126.978)).toEqual({ nx: 60, ny: 127 }));
  it("부산시청 → (98, 76)", () => expect(latLonToGrid(35.1796, 129.0756)).toEqual({ nx: 98, ny: 76 }));
  it("제주시청 → (53, 38)", () => expect(latLonToGrid(33.4996, 126.5312)).toEqual({ nx: 53, ny: 38 }));
});

describe("KST 시간 유틸", () => {
  it("UTC 20:00 은 KST 다음날", () => expect(kstDate(new Date("2026-12-19T20:00:00Z"))).toBe("2026-12-20"));
  it("외출 시간대 → 예보 시각", () => {
    expect(windowHours("07:30-08:30")).toEqual([7, 8]);
    expect(windowHours("18:00-18:30")).toEqual([18]);
  });
});

describe("단기예보 발표시각", () => {
  it("KST 05:09 → 02시 발표", () =>
    expect(latestBase(new Date("2026-12-19T20:09:00Z"))).toEqual({ baseDate: "20261220", baseTime: "0200" }));
  it("KST 05:10 → 05시 발표", () =>
    expect(latestBase(new Date("2026-12-19T20:10:00Z"))).toEqual({ baseDate: "20261220", baseTime: "0500" }));
  it("KST 01:00 → 전날 23시 발표", () =>
    expect(latestBase(new Date("2026-12-19T16:00:00Z"))).toEqual({ baseDate: "20261219", baseTime: "2300" }));
});

describe("응답 파싱", () => {
  it("강수량 문자열", () => {
    expect(parseAmount("강수없음")).toBe(0);
    expect(parseAmount("1mm 미만")).toBe(0.5);
    expect(parseAmount("3.0mm")).toBe(3);
    expect(parseAmount("30.0~50.0mm")).toBe(30);
    expect(parseAmount("50.0mm 이상")).toBe(50);
    expect(parseAmount("적설없음")).toBe(0);
  });

  it("단기예보 item → 시간별", () => {
    const mk = (category: string, fcstTime: string, fcstValue: string, fcstDate = "20261220"): VilageItem => ({
      baseDate: "20261219", baseTime: "2300", category, fcstDate, fcstTime, fcstValue, nx: 60, ny: 127,
    });
    const hourly = vilageItemsToHourly(
      [
        mk("TMP", "0700", "-3"), mk("WSD", "0700", "5.2"), mk("PTY", "0700", "3"), mk("POP", "0700", "70"),
        mk("SNO", "0700", "1cm 미만"), mk("PCP", "0700", "강수없음"), mk("REH", "0700", "80"),
        mk("TMP", "0700", "10", "20261221"), // 다른 날짜는 무시
      ],
      "20261220",
    );
    expect(hourly).toEqual({ "07": { tmp: -3, wsd: 5.2, pty: 3, pop: 70, pcp: 0, sno: 0.5, reh: 80, sky: null } });
  });

  it("ASOS item → 시간별", () => {
    const h = asosItemsToHourly([{ tm: "2026-12-19 08:00", ta: "1.5", ws: "3.4", hm: "55", rn: "" }]);
    expect(h["08"]).toMatchObject({ tmp: 1.5, wsd: 3.4, pty: 0, reh: 55 });
  });

  it("가장 가까운 ASOS 지점", () => {
    expect(nearestStation(37.5665, 126.978).name).toBe("서울");
    expect(nearestStation(35.1796, 129.0756).name).toBe("부산");
  });
});

describe("체감온도", () => {
  it("영하 + 바람이면 기온보다 낮다", () => expect(feelsLike(-5, 6, 50)).toBeLessThan(-10));
  it("무풍이면 기온 그대로", () => expect(feelsLike(5, 0.5, 50)).toBe(5));
});

const hour = (tmp: number, wsd = 1, extra: Partial<HourlyWeather[string]> = {}) => ({
  tmp, wsd, pty: 0, pop: 0, pcp: 0, sno: 0, reh: 50, sky: 1, ...extra,
});

describe("비교 브리핑", () => {
  it("어제보다 체감 -N°C, 바람 강함", () => {
    const today: HourlyWeather = { "07": hour(0, 8), "08": hour(1, 8) };
    const yest: HourlyWeather = { "07": hour(3, 2), "08": hour(4, 2) };
    const t = summarizeWindow(today, "07:30-08:30");
    const y = summarizeWindow(yest, "07:30-08:30");
    const b = compareBriefing([t], [y]);
    expect(b.feelsDiff).toBeLessThan(-3);
    expect(b.text).toMatch(/^어제보다 체감 -\d+°C, 바람 강함$/);
  });
  it("어제 데이터가 없으면 그렇게 말한다", () => {
    const t = summarizeWindow({ "18": hour(10) }, "18:00-18:30");
    expect(compareBriefing([t], [null]).text).toContain("어제 데이터 없음");
  });
});
