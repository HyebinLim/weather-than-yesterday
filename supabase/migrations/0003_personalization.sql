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
-- 이후 마이그레이션(0005, 0006)이 더 새 버전을 만들었으면 건드리지 않는다 (다시 실행해도 안전하게)
do $guard$ begin
  if not exists (select 1 from pg_proc where proname = 'outer_warmth' and pronamespace = 'public'::regnamespace) then
    execute $f$
create or replace function public.outer_warmth(p_id text)
returns int language sql immutable as $$
  select coalesce(array_position(
    array['none','cardigan','jacket_trench','fleece','light_padding','wool_coat','short_padding','long_padding'],
    coalesce(p_id, 'none')), 1)
$$;
    $f$;
  end if;
end $guard$;

-- 피드백: p_worn_outer 가 null 이면 '추천대로 입었어'.
-- 다르게 입었다면 추천보다 얇게/두껍게 입은 것과 느낌을 함께 보고 보정한다.
--   더 얇게 입고 추웠다 → 당연한 결과라 그대로     | 더 얇게 입고 괜찮/더웠다 → +1 (더위를 타는 편)
--   더 두껍게 입고 더웠다 → 당연한 결과라 그대로   | 더 두껍게 입고 괜찮/추웠다 → -1 (추위를 타는 편)
do $guard$ begin
  if not exists (select 1 from pg_proc where proname = 'submit_outfit_feedback' and pronargs >= 4
                 and pronamespace = 'public'::regnamespace) then
    drop function if exists public.submit_outfit_feedback(date, text);
    execute $f$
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
    $f$;
    grant execute on function public.submit_outfit_feedback(date, text, text) to authenticated;
  end if;
end $guard$;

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
