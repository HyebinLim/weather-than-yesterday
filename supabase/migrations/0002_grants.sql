-- Weather than Yesterday — 테이블 권한(GRANT)
-- 최근 Supabase 프로젝트는 SQL로 만든 public 테이블에 anon/authenticated/service_role
-- 기본 권한을 자동으로 주지 않는다. 권한이 없으면 RLS 이전 단계에서
-- "permission denied for table ..." (42501) 로 막히므로 필요한 권한만 명시적으로 준다.
-- 실제 행 단위 접근 제어는 0001의 RLS 정책이 담당한다. 여러 번 실행해도 안전하다.

grant usage on schema public to authenticated, service_role;

-- 로그인 사용자: 자기 프로필/피드백 로그 읽기·쓰기 (RLS로 본인 행만)
grant select, insert, update on public.user_profiles        to authenticated;
grant select, insert, update on public.outfit_feedback_logs to authenticated;
-- 로그인 사용자: 날씨 캐시는 읽기만
grant select on public.daily_weather_cache to authenticated;

-- 서버(service role): 날씨 캐시 쓰기 등 전체 권한 (RLS 우회)
grant select, insert, update, delete on public.user_profiles        to service_role;
grant select, insert, update, delete on public.outfit_feedback_logs to service_role;
grant select, insert, update, delete on public.daily_weather_cache  to service_role;

-- 비로그인(anon)에게는 아무 권한도 주지 않는다.
