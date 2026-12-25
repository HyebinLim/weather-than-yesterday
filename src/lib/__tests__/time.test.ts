import { describe, expect, it } from "vitest";
import { activityWindows } from "@/lib/time";

describe("오늘 활동 시간대", () => {
  it("오전 설정 시간대 · 오후 · 밤(22시 또는 저녁 시간대 끝까지)", () => {
    expect(activityWindows("07:30-08:30", "18:00-18:30")).toEqual([
      { label: "오전", window: "07:30-08:30" },
      { label: "오후", window: "12:00-17:59" },
      { label: "밤", window: "18:00-21:59" },
    ]);
    expect(activityWindows("09:00-10:00", "22:00-23:30").at(-1)).toEqual({ label: "밤", window: "18:00-23:30" });
  });
});
