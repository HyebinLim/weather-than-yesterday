-- 0003 + 0004 + 0005 한 번에 실행용 (모바일 복사용 합본). 여러 번 실행해도 안전합니다.

-- ===== 0003_personalization =====
-- ============================================================================
-- 0003: 개인화 확장 — 이동 방식, 내 옷장, 실제 입은 아우터 피드백, 푸시 알림 구독
-- 0001, 0002 다음에 실행하세요. 여러 번 실행해도 안전합니다.
-- ============================================================================

-- ── 1) 이동 방식 + 내 옷장 ──────────────────────────────────────────────
alter table public.user_profiles
  add column if not exists commute_mode text not null default 'transit',
  add column if not exists owned_items  text[] not null default '{}';

do $$ begin
  alter table public.user_profiles
    add constraint user_profiles_commute_mode_check check (commute_mode in ('walk', 'transit', 'car'));
exception when duplicate_object then null; end $$;

-- ── 2) 실제로 입은 아우터 기록 ─────────────────────────────────────────
alter table public.outfit_feedback_logs
  add column if not exists followed   boolean,
  add column if not exists worn_outer text;   -- 아우터 id 또는 'none'

-- 아우터 따뜻한 순서 (catalog.ts 의 OUTERS 범위와 맞춤)
create or replace function public.outer_warmth(p_id text)
returns int language sql immutable as $$
  select coalesce(array_position(
    array['none','cardigan','jacket_trench','fleece','light_padding','wool_coat','short_padding','long_padding'],
    coalesce(p_id, 'none')), 1)
$$;

-- 피드백: p_worn_outer 가 null 이면 '추천대로 입었어'.
-- 다르게 입었다면 추천보다 얇게/두껍게 입은 것과 느낌을 함께 보고 보정한다.
--   더 얇게 입고 추웠다 → 당연한 결과라 그대로     | 더 얇게 입고 괜찮/더웠다 → +1 (더위를 타는 편)
--   더 두껍게 입고 더웠다 → 당연한 결과라 그대로   | 더 두껍게 입고 괜찮/추웠다 → -1 (추위를 타는 편)
drop function if exists public.submit_outfit_feedback(date, text);
create or replace function public.submit_outfit_feedback(p_date date, p_feedback text, p_worn_outer text default null)
returns double precision language plpgsql security invoker as $$
declare
  v_prev   text;
  v_rec    text;
  v_cmp    int;
  v_delta  double precision;
  v_offset double precision;
begin
  if p_feedback not in ('ok', 'cold', 'hot') then
    raise exception 'invalid feedback %', p_feedback;
  end if;

  select feedback, recommended_outfit -> 'outer' ->> 'id'
    into v_prev, v_rec
    from public.outfit_feedback_logs
   where user_id = auth.uid() and date = p_date
   for update;

  if not found then
    raise exception 'no outfit log for %', p_date;
  end if;
  if v_prev is not null then
    select temp_offset into v_offset from public.user_profiles where id = auth.uid();
    return v_offset;
  end if;

  update public.outfit_feedback_logs
     set feedback = p_feedback,
         followed = (p_worn_outer is null),
         worn_outer = coalesce(p_worn_outer, v_rec, 'none')
   where user_id = auth.uid() and date = p_date;

  v_cmp := case when p_worn_outer is null then 0
                else sign(public.outer_warmth(p_worn_outer) - public.outer_warmth(v_rec)) end;

  v_delta := case
    when v_cmp < 0 then case p_feedback when 'cold' then 0 else 1 end
    when v_cmp > 0 then case p_feedback when 'hot' then 0 else -1 end
    else case p_feedback when 'cold' then -1 when 'hot' then 1 else 0 end
  end;

  update public.user_profiles
     set temp_offset = greatest(-6, least(6, temp_offset + v_delta))
   where id = auth.uid()
  returning temp_offset into v_offset;

  return v_offset;
end $$;

grant execute on function public.submit_outfit_feedback(date, text, text) to authenticated;
grant execute on function public.outer_warmth(text) to authenticated;

-- ── 3) 푸시 알림 구독 ────────────────────────────────────────────────
create table if not exists public.push_subscriptions (
  endpoint     text primary key,
  user_id      uuid not null references public.user_profiles(id) on delete cascade,
  p256dh       text not null,
  auth         text not null,
  last_sent_on date,
  created_at   timestamptz not null default now()
);
create index if not exists push_subscriptions_user_idx on public.push_subscriptions(user_id);

alter table public.push_subscriptions enable row level security;

drop policy if exists "own push subs" on public.push_subscriptions;
create policy "own push subs" on public.push_subscriptions
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

grant select, insert, update, delete on public.push_subscriptions to authenticated;
grant all on public.push_subscriptions to service_role;

-- ===== 0004_outdoor_time =====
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

-- ===== 0005_learn_from_worn =====
-- ============================================================================
-- 0005: 입은 옷으로 학습하기
--  - 피드백 때 실제로 입은 아우터·상의·하의·신발을 기록한다 (추천대로 입었으면 추천 그대로)
--  - item_stats: 옷마다 { n: 입은 횟수, shift: 따뜻함 보정(°C) }
--      n      → 자주 입는 옷을 조금 더 먼저 추천
--      shift  → 추천대로(같은 두께의) 아우터를 입고 추웠으면 +0.5, 더웠으면 -0.5 (±3)
--               "내 울코트는 남들 것보다 얇다" 같은 차이를 옷마다 따로 학습
-- 0004 다음에 실행하세요. 여러 번 실행해도 안전합니다.
-- ============================================================================
alter table public.user_profiles
  add column if not exists item_stats jsonb not null default '{}'::jsonb;

alter table public.outfit_feedback_logs
  add column if not exists worn_items jsonb;

drop function if exists public.submit_outfit_feedback(date, text);
drop function if exists public.submit_outfit_feedback(date, text, text);
create or replace function public.submit_outfit_feedback(
  p_date date,
  p_feedback text,
  p_worn_outer text default null,
  p_worn jsonb default null          -- {"outer": "...", "top": "...", "bottom": "...", "shoes": "..."} 다르게 입은 경우
)
returns double precision language plpgsql security invoker as $$
declare
  v_prev   text;
  v_rec    jsonb;
  v_worn   jsonb;
  v_rec_outer  text;
  v_worn_outer text;
  v_cmp    int;
  v_delta  double precision;
  v_offset double precision;
  v_stats  jsonb;
  v_cur    jsonb;
  v_id     text;
  v_shift  double precision;
  v_followed boolean := p_worn is null and p_worn_outer is null;
begin
  if p_feedback not in ('ok', 'cold', 'hot') then
    raise exception 'invalid feedback %', p_feedback;
  end if;

  select feedback, recommended_outfit into v_prev, v_rec
    from public.outfit_feedback_logs
   where user_id = auth.uid() and date = p_date
   for update;
  if not found then
    raise exception 'no outfit log for %', p_date;
  end if;
  if v_prev is not null then
    select temp_offset into v_offset from public.user_profiles where id = auth.uid();
    return v_offset;
  end if;

  -- 추천된 옷 (id), 그 위에 사용자가 바꿔 입은 것을 덮는다
  v_worn := jsonb_strip_nulls(jsonb_build_object(
    'outer',  coalesce(v_rec -> 'outer'  ->> 'id', 'none'),
    'top',    v_rec -> 'top'    ->> 'id',
    'bottom', v_rec -> 'bottom' ->> 'id',
    'shoes',  v_rec -> 'shoes'  ->> 'id'));
  if p_worn is not null then v_worn := v_worn || jsonb_strip_nulls(p_worn); end if;
  if p_worn_outer is not null then v_worn := v_worn || jsonb_build_object('outer', p_worn_outer); end if;

  v_rec_outer  := coalesce(v_rec -> 'outer' ->> 'id', 'none');
  v_worn_outer := coalesce(v_worn ->> 'outer', 'none');

  update public.outfit_feedback_logs
     set feedback = p_feedback, followed = v_followed, worn_outer = v_worn_outer, worn_items = v_worn
   where user_id = auth.uid() and date = p_date;

  -- 전체 보정값 (0003과 같은 규칙: 아우터를 더 얇게/두껍게 입었으면 결과를 감안)
  v_cmp := sign(public.outer_warmth(v_worn_outer) - public.outer_warmth(v_rec_outer));
  v_delta := case
    when v_cmp < 0 then case p_feedback when 'cold' then 0 else 1 end
    when v_cmp > 0 then case p_feedback when 'hot' then 0 else -1 end
    else case p_feedback when 'cold' then -1 when 'hot' then 1 else 0 end
  end;

  -- 옷마다 학습
  select coalesce(item_stats, '{}'::jsonb) into v_stats from public.user_profiles where id = auth.uid() for update;
  for v_id in select value from jsonb_each_text(v_worn) loop
    continue when v_id = 'none';
    v_cur := coalesce(v_stats -> v_id, '{"n": 0, "shift": 0}'::jsonb);
    v_shift := coalesce((v_cur ->> 'shift')::double precision, 0);
    if v_id = v_worn_outer and v_cmp = 0 then
      v_shift := greatest(-3, least(3, v_shift + case p_feedback when 'cold' then 0.5 when 'hot' then -0.5 else 0 end));
    end if;
    v_stats := jsonb_set(v_stats, array[v_id],
      jsonb_build_object('n', coalesce((v_cur ->> 'n')::int, 0) + 1, 'shift', v_shift));
  end loop;

  update public.user_profiles
     set temp_offset = greatest(-6, least(6, temp_offset + v_delta)),
         item_stats  = v_stats
   where id = auth.uid()
  returning temp_offset into v_offset;

  return v_offset;
end $$;

grant execute on function public.submit_outfit_feedback(date, text, text, jsonb) to authenticated;

-- 설정 화면에서 '앱이 알게 된 옷'을 하나씩 잊게 하기
create or replace function public.forget_item(p_item_id text)
returns jsonb language sql security invoker as $$
  update public.user_profiles set item_stats = item_stats - p_item_id
   where id = auth.uid()
  returning item_stats;
$$;
grant execute on function public.forget_item(text) to authenticated;
