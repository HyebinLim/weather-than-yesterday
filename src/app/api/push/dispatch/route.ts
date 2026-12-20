import { NextResponse, type NextRequest } from "next/server";
import webpush from "web-push";
import { isFeedbackPushDue } from "@/lib/push";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { kstDate, kstParts } from "@/lib/time";

/**
 * GET /api/push/dispatch — 15분마다 스케줄러(Supabase pg_cron)가 호출.
 * 퇴근 시간대가 끝난 사용자 중 오늘 추천을 받았고 아직 피드백하지 않은 사람에게 알림을 보낸다.
 * Authorization: Bearer <CRON_SECRET>
 */
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const pub = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const priv = process.env.VAPID_PRIVATE_KEY;
  const admin = supabaseAdmin();
  if (!pub || !priv || !admin) return NextResponse.json({ error: "not_configured" }, { status: 503 });
  webpush.setVapidDetails(process.env.VAPID_SUBJECT ?? "https://weather-than-yesterday.vercel.app", pub, priv);

  const now = new Date();
  const today = kstDate(now);
  const p = kstParts(now);
  const nowMin = p.hour * 60 + p.minute;

  const { data: subs, error } = await admin
    .from("push_subscriptions")
    .select("endpoint, p256dh, auth, user_id, last_sent_on, user_profiles(evening_window)");
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const due = (subs ?? []).filter((s) => {
    const prof = (Array.isArray(s.user_profiles) ? s.user_profiles[0] : s.user_profiles) as { evening_window: string } | null;
    return prof && isFeedbackPushDue(prof.evening_window, nowMin, s.last_sent_on, today);
  });
  if (due.length === 0) return NextResponse.json({ sent: 0 });

  // 오늘 추천을 받았고 아직 답하지 않은 사용자만
  const { data: logs } = await admin
    .from("outfit_feedback_logs")
    .select("user_id")
    .eq("date", today)
    .is("feedback", null)
    .in("user_id", [...new Set(due.map((s) => s.user_id))]);
  const waiting = new Set((logs ?? []).map((l) => l.user_id));

  let sent = 0;
  const gone: string[] = [];
  const done: string[] = [];
  await Promise.all(
    due
      .filter((s) => waiting.has(s.user_id))
      .map(async (s) => {
        try {
          await webpush.sendNotification(
            { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
            JSON.stringify({
              title: "오늘 옷 어땠어요?",
              body: "딱 맞았는지 한 번만 눌러 주세요. 내일 추천이 더 잘 맞아요.",
              url: "/",
            }),
            { TTL: 60 * 60 * 3, urgency: "normal" },
          );
          sent++;
          done.push(s.endpoint);
        } catch (e) {
          const code = (e as { statusCode?: number }).statusCode;
          if (code === 404 || code === 410) gone.push(s.endpoint); // 구독 만료
        }
      }),
  );
  if (done.length) await admin.from("push_subscriptions").update({ last_sent_on: today }).in("endpoint", done);
  if (gone.length) await admin.from("push_subscriptions").delete().in("endpoint", gone);

  return NextResponse.json({ sent, expired: gone.length });
}
