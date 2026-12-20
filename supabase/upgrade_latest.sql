-- 0003_personalization.sql + 0004_outdoor_time.sql + 0005_learn_from_worn.sql + 0006_clothing_catalog.sql 합본 (0001, 0002 를 실행한 프로젝트용). 여러 번 실행해도 안전합니다.

-- ===== 0003_personalization.sql =====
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

-- ===== 0004_outdoor_time.sql =====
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

-- ===== 0005_learn_from_worn.sql =====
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

-- ===== 0006_clothing_catalog.sql =====
-- ============================================================================
-- 0006: 옷 카탈로그를 DB로 (clothing_items) + 원피스·치마·스타킹
--  - 앱은 이 테이블에서 추천 후보를 읽어요. Table Editor 에서 옷을 더하거나 고치면 10분 안에 반영돼요.
--    (min_temp ~ max_temp: 어울리는 개인 체감온도 °C, styles: office/casual/sporty, 비우면 모두)
--  - slot: outer, top, bottom, onepiece, legwear, shoes, extra
--  - needs_legwear: 치마·원피스 — 날씨에 맞는 스타킹(legwear)을 같이 추천
--  - rule(챙길 것): rain, maybe_rain, cold(체감이 범위 안), hot(가장 더울 때가 범위 안), layering
--  - user_profiles.skirt_ok: '원피스·치마도 입어요'
-- 0005 다음에 실행하세요. 여러 번 실행해도 안전합니다 (기본 옷 목록은 덮어쓰고, 직접 추가한 옷은 그대로).
-- 이 파일은 scripts/catalog-sql.mjs 로 만들어요 — 기본 목록을 바꿀 땐 catalog-seed.json 을 고친 뒤 npm run catalog:sql
-- ============================================================================
create table if not exists public.clothing_items (
  id             text primary key,
  slot           text not null check (slot in ('outer','top','bottom','onepiece','legwear','shoes','extra')),
  name           text not null,
  emoji          text not null default '👕',
  min_temp       double precision not null,
  max_temp       double precision not null,
  styles         text[] not null default '{}',
  windproof      boolean not null default false,
  waterproof     boolean not null default false,
  avoid_when_wet boolean not null default false,
  needs_legwear  boolean not null default false,
  rule           text check (rule in ('rain','maybe_rain','cold','hot','layering')),
  sort           int not null default 1000,
  active         boolean not null default true,
  updated_at     timestamptz not null default now(),
  check (min_temp <= max_temp)
);

alter table public.clothing_items enable row level security;
drop policy if exists "catalog readable" on public.clothing_items;
create policy "catalog readable" on public.clothing_items for select to authenticated using (true);
grant select on public.clothing_items to authenticated;
grant all on public.clothing_items to service_role;

insert into public.clothing_items
  (id, slot, name, emoji, min_temp, max_temp, styles, windproof, waterproof, avoid_when_wet, needs_legwear, rule, sort)
values
  ('cardigan', 'outer', '가디건', '🧶', 15, 22, '{}'::text[], false, false, false, false, null, 0),
  ('denim_jacket', 'outer', '청자켓', '🧥', 14, 21, array['casual']::text[], false, false, false, false, null, 10),
  ('blazer', 'outer', '블레이저', '👔', 14, 22, array['office']::text[], false, false, false, false, null, 20),
  ('hooded_zipup', 'outer', '후드 집업', '🧥', 13, 20, array['casual','sporty']::text[], false, false, false, false, null, 30),
  ('jacket_trench', 'outer', '자켓/트렌치', '🧥', 10, 19, '{}'::text[], true, false, false, false, null, 40),
  ('windbreaker', 'outer', '바람막이', '🌬️', 10, 20, array['casual','sporty']::text[], true, false, false, false, null, 50),
  ('leather_jacket', 'outer', '가죽 자켓', '🧥', 8, 16, array['casual']::text[], true, false, false, false, null, 60),
  ('fleece', 'outer', '플리스', '🐑', 6, 16, '{}'::text[], false, false, false, false, null, 70),
  ('padded_vest', 'outer', '패딩 조끼', '🦺', 6, 14, array['casual','sporty']::text[], false, false, false, false, null, 80),
  ('field_jacket', 'outer', '야상·필드 자켓', '🧥', 5, 13, array['casual']::text[], true, false, false, false, null, 90),
  ('light_padding', 'outer', '경량패딩', '🪶', 3, 13, '{}'::text[], true, false, false, false, null, 100),
  ('wool_coat', 'outer', '울코트', '🧥', 0, 11, '{}'::text[], false, false, false, false, null, 110),
  ('mustang', 'outer', '무스탕', '🐏', -8, 5, array['casual','office']::text[], true, false, false, false, null, 120),
  ('short_padding', 'outer', '숏패딩', '🧊', -12, 5, '{}'::text[], true, false, false, false, null, 130),
  ('long_padding', 'outer', '롱패딩', '🛡️', -30, 2, '{}'::text[], true, false, false, false, null, 140),
  ('top_sleeveless', 'top', '민소매·나시', '🎽', 27, 45, array['casual','sporty']::text[], false, false, false, false, null, 150),
  ('top_tee', 'top', '반팔 티셔츠', '👕', 23, 45, array['casual','sporty']::text[], false, false, false, false, null, 160),
  ('top_sports_tee', 'top', '기능성 반팔', '🎽', 20, 45, array['sporty']::text[], false, false, false, false, null, 170),
  ('top_short_shirt', 'top', '반팔 셔츠', '👔', 23, 45, array['office']::text[], false, false, false, false, null, 180),
  ('top_short_blouse', 'top', '반팔 블라우스', '👚', 22, 35, array['office','casual']::text[], false, false, false, false, null, 190),
  ('top_linen', 'top', '린넨 셔츠', '👔', 26, 45, array['office','casual']::text[], false, false, false, false, null, 200),
  ('top_polo', 'top', '카라 티셔츠(폴로)', '👕', 20, 28, array['office','casual']::text[], false, false, false, false, null, 210),
  ('top_longsleeve', 'top', '긴팔 티셔츠', '👕', 17, 23, array['casual','sporty']::text[], false, false, false, false, null, 220),
  ('top_shirt', 'top', '긴팔 셔츠·블라우스', '👔', 12, 23, array['office','casual']::text[], false, false, false, false, null, 230),
  ('top_knit_vest', 'top', '셔츠 + 니트 조끼', '🧶', 12, 18, array['office','casual']::text[], false, false, false, false, null, 240),
  ('top_knit_thin', 'top', '얇은 니트', '🧶', 12, 19, array['office','casual']::text[], false, false, false, false, null, 250),
  ('top_sweatshirt', 'top', '맨투맨', '👕', 10, 19, array['casual']::text[], false, false, false, false, null, 260),
  ('top_flannel', 'top', '플란넬·체크 셔츠', '👕', 9, 17, array['casual']::text[], false, false, false, false, null, 270),
  ('top_hoodie', 'top', '후드티', '🧥', 8, 19, array['sporty','casual']::text[], false, false, false, false, null, 280),
  ('top_knit', 'top', '도톰한 니트', '🧶', -30, 11, array['office','casual']::text[], false, false, false, false, null, 290),
  ('top_turtleneck', 'top', '터틀넥 니트', '🧣', -30, 8, array['office','casual']::text[], false, false, false, false, null, 300),
  ('top_fleece_mockneck', 'top', '기모 목폴라 티', '🧣', -20, 6, array['casual','office']::text[], false, false, false, false, null, 310),
  ('top_brushed', 'top', '기모 맨투맨·후드', '🧸', -30, 9, array['casual','sporty']::text[], false, false, false, false, null, 320),
  ('op_sleeveless', 'onepiece', '민소매 원피스', '👗', 26, 45, array['casual']::text[], false, false, false, true, null, 330),
  ('op_linen', 'onepiece', '린넨 원피스', '👗', 24, 45, array['casual']::text[], false, false, false, true, null, 340),
  ('op_summer', 'onepiece', '반팔 원피스', '👗', 22, 40, array['casual','office']::text[], false, false, false, true, null, 350),
  ('op_jumpsuit', 'onepiece', '점프수트', '👗', 15, 26, array['casual']::text[], false, false, false, false, null, 360),
  ('op_shirt', 'onepiece', '셔츠 원피스', '👗', 15, 24, array['office','casual']::text[], false, false, false, true, null, 370),
  ('op_longsleeve', 'onepiece', '긴팔 원피스', '👗', 12, 21, array['office','casual']::text[], false, false, false, true, null, 380),
  ('op_knit', 'onepiece', '니트 원피스', '👗', -5, 13, array['office','casual']::text[], false, false, false, true, null, 390),
  ('op_wool', 'onepiece', '울·기모 원피스', '👗', -15, 6, array['office','casual']::text[], false, false, false, true, null, 400),
  ('bottom_shorts', 'bottom', '반바지', '🩳', 26, 45, array['casual','sporty']::text[], false, false, false, false, null, 410),
  ('bottom_linen', 'bottom', '린넨 팬츠', '👖', 24, 45, array['office','casual']::text[], false, false, false, false, null, 420),
  ('bottom_cotton', 'bottom', '면바지', '👖', 15, 27, array['casual','office']::text[], false, false, false, false, null, 430),
  ('bottom_wide', 'bottom', '와이드 팬츠', '👖', 12, 26, array['casual','office']::text[], false, false, false, false, null, 440),
  ('bottom_slacks', 'bottom', '슬랙스', '👖', 5, 27, array['office']::text[], false, false, false, false, null, 450),
  ('bottom_jeans', 'bottom', '청바지', '👖', 5, 22, array['casual']::text[], false, false, false, false, null, 460),
  ('bottom_cargo', 'bottom', '카고 팬츠', '👖', 8, 22, array['casual','sporty']::text[], false, false, false, false, null, 470),
  ('bottom_jogger', 'bottom', '조거 팬츠', '🏃', 8, 25, array['sporty']::text[], false, false, false, false, null, 480),
  ('bottom_leggings', 'bottom', '레깅스', '🏃', 8, 22, array['sporty']::text[], false, false, false, false, null, 490),
  ('bottom_corduroy', 'bottom', '코듀로이 팬츠', '👖', -2, 14, array['casual']::text[], false, false, false, false, null, 500),
  ('bottom_wool_slacks', 'bottom', '울·기모 슬랙스', '👖', -30, 8, array['office']::text[], false, false, false, false, null, 510),
  ('bottom_brushed_jeans', 'bottom', '기모 청바지', '👖', -15, 6, array['casual']::text[], false, false, false, false, null, 520),
  ('bottom_brushed', 'bottom', '기모 바지', '👖', -30, 8, array['casual','sporty']::text[], false, false, false, false, null, 530),
  ('skirt_mini', 'bottom', '미니·플리츠 스커트', '👗', 14, 30, array['casual']::text[], false, false, false, true, null, 540),
  ('skirt_denim', 'bottom', '데님 스커트', '👗', 13, 26, array['casual']::text[], false, false, false, true, null, 550),
  ('skirt_h', 'bottom', 'H라인 스커트', '👗', 10, 24, array['office']::text[], false, false, false, true, null, 560),
  ('skirt_long', 'bottom', '롱 스커트', '👗', 16, 30, array['casual','office']::text[], false, false, true, true, null, 570),
  ('skirt_long_knit', 'bottom', '롱 니트 스커트', '👗', -5, 12, array['casual','office']::text[], false, false, false, true, null, 580),
  ('skirt_wool', 'bottom', '울·모직 스커트', '👗', -10, 12, array['office','casual']::text[], false, false, false, true, null, 590),
  ('leg_nude', 'legwear', '살색 스타킹', '🦵', 14, 24, array['office','casual']::text[], false, false, false, false, null, 600),
  ('leg_knee_socks', 'legwear', '니삭스·롱삭스', '🧦', 12, 20, array['casual']::text[], false, false, false, false, null, 610),
  ('leg_black_sheer', 'legwear', '검정 스타킹(20~40D)', '🖤', 11, 20, array['office','casual']::text[], false, false, false, false, null, 620),
  ('leg_black_opaque', 'legwear', '검정 불투명 스타킹(80D)', '🖤', 4, 14, array['office','casual']::text[], false, false, false, false, null, 630),
  ('leg_nude_fleece', 'legwear', '살색 기모 스타킹', '🦵', -10, 8, array['office','casual']::text[], false, false, false, false, null, 640),
  ('leg_black_fleece', 'legwear', '검정 기모 스타킹', '🖤', -15, 8, array['office','casual']::text[], false, false, false, false, null, 650),
  ('leg_fleece_leggings', 'legwear', '기모 레깅스', '🖤', -20, 4, array['casual','sporty']::text[], false, false, false, false, null, 660),
  ('shoes_sandal', 'shoes', '샌들', '🩴', 25, 45, array['casual','sporty']::text[], false, false, true, false, null, 670),
  ('shoes_mule', 'shoes', '뮬·슬링백', '👡', 18, 32, array['office','casual']::text[], false, false, true, false, null, 680),
  ('shoes_heels', 'shoes', '펌프스·힐', '👠', 10, 28, array['office']::text[], false, false, true, false, null, 690),
  ('shoes_flats', 'shoes', '플랫슈즈·메리제인', '🥿', 8, 30, array['office','casual']::text[], false, false, true, false, null, 700),
  ('shoes_sneakers', 'shoes', '스니커즈', '👟', -5, 30, array['casual']::text[], false, false, true, false, null, 710),
  ('shoes_running', 'shoes', '러닝화', '👟', -5, 35, array['sporty']::text[], false, false, true, false, null, 720),
  ('shoes_loafer', 'shoes', '로퍼·구두', '👞', 0, 35, array['office']::text[], false, false, true, false, null, 730),
  ('shoes_ankle_boots', 'shoes', '앵클부츠', '👢', -3, 14, array['office','casual']::text[], false, false, false, false, null, 740),
  ('shoes_boots', 'shoes', '워커·첼시 부츠', '🥾', -15, 8, array['casual','office']::text[], false, false, false, false, null, 750),
  ('shoes_long_boots', 'shoes', '롱부츠', '👢', -10, 10, array['office','casual']::text[], false, false, false, false, null, 760),
  ('shoes_winter_boots', 'shoes', '방한화·어그', '🥾', -30, -3, array['casual','sporty']::text[], false, false, false, false, null, 770),
  ('shoes_waterproof', 'shoes', '방수 스니커즈(고어텍스)', '💧', -30, 30, array['casual','sporty','office']::text[], false, true, false, false, null, 780),
  ('shoes_rain_boots', 'shoes', '레인부츠', '🌧️', -5, 45, array['casual','office']::text[], false, true, false, false, null, 790),
  ('shoes_waterproof_boots', 'shoes', '방수 부츠(미끄럼 방지)', '❄️', -30, 10, array['casual','office','sporty']::text[], false, true, false, false, null, 800),
  ('extra_umbrella', 'extra', '우산', '☂️', -50, 50, '{}'::text[], false, false, false, false, 'rain', 810),
  ('extra_folding_umbrella', 'extra', '접이식 우산', '🌂', -50, 50, '{}'::text[], false, false, false, false, 'maybe_rain', 820),
  ('extra_heat_inner', 'extra', '발열 내의', '🔥', -50, 4, '{}'::text[], false, false, false, false, 'cold', 830),
  ('extra_scarf', 'extra', '목도리', '🧣', -50, 5, '{}'::text[], false, false, false, false, 'cold', 840),
  ('extra_gloves', 'extra', '장갑', '🧤', -50, 0, '{}'::text[], false, false, false, false, 'cold', 850),
  ('extra_beanie', 'extra', '비니·귀마개', '🧢', -50, -5, '{}'::text[], false, false, false, false, 'cold', 860),
  ('extra_hot_pack', 'extra', '핫팩', '♨️', -50, -8, '{}'::text[], false, false, false, false, 'cold', 870),
  ('extra_sunscreen', 'extra', '선크림·모자', '🧴', 27, 50, '{}'::text[], false, false, false, false, 'hot', 880),
  ('extra_ac_layer', 'extra', '냉방 대비 얇은 걸칠 것', '🧶', 28, 50, '{}'::text[], false, false, false, false, 'hot', 890),
  ('extra_handfan', 'extra', '휴대용 선풍기', '🪭', 30, 50, '{}'::text[], false, false, false, false, 'hot', 900),
  ('extra_light_layer', 'extra', '벗기 쉬운 얇은 이너', '🧅', -50, 50, '{}'::text[], false, false, false, false, 'layering', 910)
on conflict (id) do update set
  slot = excluded.slot, name = excluded.name, emoji = excluded.emoji,
  min_temp = excluded.min_temp, max_temp = excluded.max_temp, styles = excluded.styles,
  windproof = excluded.windproof, waterproof = excluded.waterproof, avoid_when_wet = excluded.avoid_when_wet,
  needs_legwear = excluded.needs_legwear, rule = excluded.rule, sort = excluded.sort, updated_at = now();

alter table public.user_profiles
  add column if not exists skirt_ok boolean not null default false;

-- 아우터 따뜻한 정도: 카탈로그의 min_temp 가 낮을수록 따뜻함 (새로 추가한 아우터도 자동으로 비교됨)
drop function if exists public.outer_warmth(text);
create function public.outer_warmth(p_id text)
returns double precision language sql stable as $$
  select case
    when p_id is null or p_id = 'none' then -1000
    else coalesce((select -min_temp from public.clothing_items where id = p_id and slot = 'outer'), 0)
  end
$$;
grant execute on function public.outer_warmth(text) to authenticated;

-- 피드백: 추천된 스타킹도 '입은 옷'으로 기록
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
    'shoes',  v_rec -> 'shoes'  ->> 'id',
    'legwear', v_rec -> 'legwear' ->> 'id'));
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
