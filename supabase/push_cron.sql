-- ============================================================================
-- 퇴근 후 피드백 알림 스케줄러 (Supabase pg_cron + pg_net)
-- 15분마다 배포된 앱의 /api/push/dispatch 를 호출합니다.
-- <CRON_SECRET> 을 Vercel 환경변수 CRON_SECRET 과 같은 값으로 바꾼 뒤 SQL Editor 에서 실행하세요.
-- 여러 번 실행해도 안전합니다 (같은 이름의 작업을 지우고 다시 만듭니다).
-- ============================================================================
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

select cron.unschedule(jobid) from cron.job where jobname = 'wty-feedback-push';

select cron.schedule(
  'wty-feedback-push',
  '*/15 * * * *',
  $job$
  select net.http_get(
    url := 'https://weather-than-yesterday.vercel.app/api/push/dispatch',
    headers := jsonb_build_object('Authorization', 'Bearer <CRON_SECRET>'),
    timeout_milliseconds := 20000
  );
  $job$
);
