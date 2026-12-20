import { describe, expect, it } from "vitest";
import { isFeedbackPushDue } from "@/lib/push";
describe("퇴근 후 피드백 알림 시점", () => {
  const T = "2026-12-20";
  it("퇴근 시간대가 끝난 뒤 3시간 안에만", () => {
    expect(isFeedbackPushDue("18:00-18:30", 18 * 60 + 29, null, T)).toBe(false);
    expect(isFeedbackPushDue("18:00-18:30", 18 * 60 + 30, null, T)).toBe(true);
    expect(isFeedbackPushDue("18:00-18:30", 21 * 60 + 29, null, T)).toBe(true);
    expect(isFeedbackPushDue("18:00-18:30", 21 * 60 + 30, null, T)).toBe(false);
  });
  it("하루 한 번, 밤 11시 이후엔 보내지 않는다", () => {
    expect(isFeedbackPushDue("18:00-18:30", 19 * 60, T, T)).toBe(false);
    expect(isFeedbackPushDue("21:00-22:00", 23 * 60, null, T)).toBe(false);
  });
});
