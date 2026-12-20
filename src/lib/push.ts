import { parseWindow } from "@/lib/time";

/** 퇴근 시간대가 끝난 뒤 3시간 안(밤 11시 전)이고, 오늘 아직 안 보냈으면 보낼 때 */
export function isFeedbackPushDue(eveningWindow: string, nowMinutes: number, lastSentOn: string | null, today: string) {
  if (lastSentOn === today) return false;
  let end: number;
  try {
    end = parseWindow(eveningWindow).end;
  } catch {
    return false;
  }
  return nowMinutes >= end && nowMinutes < end + 180 && nowMinutes < 23 * 60;
}
