-- Weather than Yesterday — 초기 스키마
-- Supabase SQL Editor에 그대로 붙여넣어 실행하거나 `supabase db push`로 적용하세요.

-- ─────────────────────────────────────────────────────────────
-- 1. user_profiles : 온보딩 결과 + 점진적 개인화 상태
-- ─────────────────────────────────────────────────────────────
create table if not exists public.user_profiles (
  id                uuid primary key references auth.users (id) on delete cascade,
  -- 'cold' (추위 많이 탐, -2°C) | 'normal' (0°C) | 'hot' (더위 많이 탐, +2°C)
  cold_sensitivity  text not null default 'normal'
                    check (cold_sensitivity in ('cold', 'normal', 'hot')),
  styles            text[] not null default '{}'
                    check (styles <@ array['office', 'casual', 'sporty']::text[]),
  owned_outers      text[] not null default '{}'
                    check (owned_outers <@ array[
                      'cardigan', 'jacket_trench', 'fleece', 'light_padding',
                      'wool_coat', 'short_padding', 'long_padding'
                    ]::text[]),
  -- 'HH:MM-HH:MM' 형식의 외출 시간대
  morning_window    text not null default '07:30-08:30'
                    check (morning_window ~ '^([01][0-9]|2[0-3]):[0-5][0-9]-([01][0-9]|2[0-3]):[0-5][0-9]$'),
  evening_window    text not null default '18:00-18:30'
                    check (evening_window ~ '^([01][0-9]|2[0-3]):[0-5][0-9]-([01][0-9]|2[0-3]):[0-5][0-9]$'),
  -- 피드백 루프로 학습되는 개인 보정값(°C). cold_sensitivity 보정과 별도로 누적된다.
  temp_offset       double precision not null default 0
                    check (temp_offset between -6 and 6),
  -- '나 이거 없어'로 제외한 아이템 id
  excluded_items    text[] not null default '{}',
  -- 기본 위치(위치 권한 거부 시 사용). 명세 외 추가 컬럼.
  lat               double precision,
  lon               double precision,
  onboarded_at      timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

-- ─────────────────────────────────────────────────────────────
-- 2. daily_weather_cache : 지역·날짜별 시간대 날씨 (오늘/어제 비교용)
--    region_code = 기상청 격자 'nx_ny'
--    hourly_json = { "07": {"tmp":3,"wsd":4.1,"pty":0,"pop":20,"pcp":0,"sno":0,"reh":60,"sky":1}, ... }
--    service role(서버)만 쓰기 가능, 로그인 사용자는 읽기만.
-- ─────────────────────────────────────────────────────────────
create table if not exists public.daily_weather_cache (
  date         date not null,
  region_code  text not null,
  hourly_json  jsonb not null,
  source       text not null default 'vilage_fcst', -- 'vilage_fcst' | 'asos'
  updated_at   timestamptz not null default now(),
  primary key (date, region_code)
);

-- ─────────────────────────────────────────────────────────────
-- 3. outfit_feedback_logs : 하루 1건, 추천 결과 + 다음 날 피드백
-- ─────────────────────────────────────────────────────────────
create table if not exists public.outfit_feedback_logs (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid not null references auth.users (id) on delete cascade,
  date                date not null,
  effective_temp      double precision not null,
  recommended_outfit  jsonb not null,
  feedback            text check (feedback in ('ok', 'cold', 'hot')),
  created_at          timestamptz not null default now(),
  unique (user_id, date)
);
create index if not exists outfit_feedback_logs_user_date_idx
  on public.outfit_feedback_logs (user_id, date desc);

-- ─────────────────────────────────────────────────────────────
-- updated_at 트리거
-- ─────────────────────────────────────────────────────────────
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

drop trigger if exists user_profiles_touch on public.user_profiles;
create trigger user_profiles_touch before update on public.user_profiles
  for each row execute function public.touch_updated_at();

-- 가입 시 빈 프로필 자동 생성 (onboarded_at이 null이면 온보딩으로 보냄)
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.user_profiles (id) values (new.id) on conflict do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ─────────────────────────────────────────────────────────────
-- RLS
-- ─────────────────────────────────────────────────────────────
alter table public.user_profiles        enable row level security;
alter table public.daily_weather_cache  enable row level security;
alter table public.outfit_feedback_logs enable row level security;

drop policy if exists "own profile read"   on public.user_profiles;
drop policy if exists "own profile insert" on public.user_profiles;
drop policy if exists "own profile update" on public.user_profiles;
create policy "own profile read"   on public.user_profiles for select using (auth.uid() = id);
create policy "own profile insert" on public.user_profiles for insert with check (auth.uid() = id);
create policy "own profile update" on public.user_profiles for update using (auth.uid() = id) with check (auth.uid() = id);

drop policy if exists "cache read" on public.daily_weather_cache;
create policy "cache read" on public.daily_weather_cache for select to authenticated using (true);

drop policy if exists "own logs read"   on public.outfit_feedback_logs;
drop policy if exists "own logs insert" on public.outfit_feedback_logs;
drop policy if exists "own logs update" on public.outfit_feedback_logs;
create policy "own logs read"   on public.outfit_feedback_logs for select using (auth.uid() = user_id);
create policy "own logs insert" on public.outfit_feedback_logs for insert with check (auth.uid() = user_id);
create policy "own logs update" on public.outfit_feedback_logs for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ─────────────────────────────────────────────────────────────
-- RPC: '나 이거 없어' — 중복 없이 excluded_items에 추가
-- ─────────────────────────────────────────────────────────────
create or replace function public.exclude_item(p_item_id text)
returns text[] language sql security invoker as $$
  update public.user_profiles
     set excluded_items = case
           when p_item_id = any(excluded_items) then excluded_items
           else array_append(excluded_items, p_item_id)
         end
   where id = auth.uid()
  returning excluded_items;
$$;

create or replace function public.restore_item(p_item_id text)
returns text[] language sql security invoker as $$
  update public.user_profiles
     set excluded_items = array_remove(excluded_items, p_item_id)
   where id = auth.uid()
  returning excluded_items;
$$;

-- ─────────────────────────────────────────────────────────────
-- RPC: 어제 추천 피드백 → temp_offset ±1°C 점진 업데이트 (한 번만 반영)
--   cold(좀 추웠어) → -1 : 체감온도를 더 낮게 봐서 더 따뜻하게 추천
--   hot (좀 더웠어) → +1 : 더 가볍게 추천
-- ─────────────────────────────────────────────────────────────
create or replace function public.submit_outfit_feedback(p_date date, p_feedback text)
returns double precision language plpgsql security invoker as $$
declare
  v_prev   text;
  v_delta  double precision;
  v_offset double precision;
begin
  if p_feedback not in ('ok', 'cold', 'hot') then
    raise exception 'invalid feedback %', p_feedback;
  end if;

  select feedback into v_prev
    from public.outfit_feedback_logs
   where user_id = auth.uid() and date = p_date
   for update;

  if not found then
    raise exception 'no outfit log for %', p_date;
  end if;
  if v_prev is not null then
    -- 이미 응답한 날은 오프셋을 다시 움직이지 않는다
    select temp_offset into v_offset from public.user_profiles where id = auth.uid();
    return v_offset;
  end if;

  update public.outfit_feedback_logs
     set feedback = p_feedback
   where user_id = auth.uid() and date = p_date;

  v_delta := case p_feedback when 'cold' then -1 when 'hot' then 1 else 0 end;

  update public.user_profiles
     set temp_offset = greatest(-6, least(6, temp_offset + v_delta))
   where id = auth.uid()
  returning temp_offset into v_offset;

  return v_offset;
end $$;

grant execute on function public.exclude_item(text)                 to authenticated;
grant execute on function public.restore_item(text)                 to authenticated;
grant execute on function public.submit_outfit_feedback(date, text) to authenticated;
