-- ============================================================================
-- 0004: 이동 방식 대신 '한 번 나갈 때 바깥에 있는 시간'으로 노출 정도를 받는다
-- 0003 다음에 실행하세요. 여러 번 실행해도 안전합니다. (commute_mode 컬럼은 더 이상 쓰지 않음)
-- ============================================================================
alter table public.user_profiles
  add column if not exists outdoor_time text not null default '30m';

do $$ begin
  alter table public.user_profiles
    add constraint user_profiles_outdoor_time_check check (outdoor_time in ('10m', '30m', '1h', '3h'));
exception when duplicate_object then null; end $$;
