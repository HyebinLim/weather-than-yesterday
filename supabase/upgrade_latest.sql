-- 0003_personalization.sql + 0004_outdoor_time.sql + 0005_learn_from_worn.sql + 0006_clothing_catalog.sql + 0007_swaps.sql + 0008_feedback_detail.sql + 0009_today_items.sql 합본 (0001, 0002 를 실행한 프로젝트용). 여러 번 실행해도 안전합니다.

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
  ('coach_jacket', 'outer', '코치 자켓', '🧥', 12, 20, array['casual','sporty']::text[], true, false, false, false, null, 150),
  ('trucker_jacket', 'outer', '트러커·워크 자켓', '🧥', 10, 18, array['casual']::text[], false, false, false, false, null, 160),
  ('tweed_jacket', 'outer', '트위드 자켓', '🧥', 11, 19, array['office','casual']::text[], false, false, false, false, null, 170),
  ('knit_cardigan_thick', 'outer', '두꺼운 니트 가디건', '🧶', 9, 16, array['casual','office']::text[], false, false, false, false, null, 180),
  ('ma1_jacket', 'outer', '항공점퍼(MA-1)', '🧥', 3, 12, array['casual']::text[], true, false, false, false, null, 190),
  ('light_padding_vest', 'outer', '경량 패딩 조끼', '🦺', 8, 16, array['casual','sporty','office']::text[], false, false, false, false, null, 200),
  ('short_wool_coat', 'outer', '숏 울코트·하프코트', '🧥', 2, 12, array['office','casual']::text[], false, false, false, false, null, 210),
  ('long_wool_coat', 'outer', '롱 울코트', '🧥', -3, 9, array['office','casual']::text[], false, false, false, false, null, 220),
  ('fur_jacket', 'outer', '퍼·뽀글이 자켓', '🐻', -3, 9, array['casual']::text[], false, false, false, false, null, 230),
  ('duck_down_coat', 'outer', '덕다운 롱코트', '🧥', -15, 3, array['office','casual']::text[], true, false, false, false, null, 240),
  ('rain_jacket', 'outer', '방수 자켓·우비', '🧥', 8, 22, array['casual','sporty']::text[], true, false, false, false, null, 250),
  ('top_sleeveless', 'top', '민소매·나시', '🎽', 27, 45, array['casual','sporty']::text[], false, false, false, false, null, 260),
  ('top_tee', 'top', '반팔 티셔츠', '👕', 23, 45, array['casual','sporty']::text[], false, false, false, false, null, 270),
  ('top_sports_tee', 'top', '기능성 반팔', '🎽', 20, 45, array['sporty']::text[], false, false, false, false, null, 280),
  ('top_short_shirt', 'top', '반팔 셔츠', '👔', 23, 45, array['office']::text[], false, false, false, false, null, 290),
  ('top_short_blouse', 'top', '반팔 블라우스', '👚', 22, 35, array['office','casual']::text[], false, false, false, false, null, 300),
  ('top_linen', 'top', '린넨 셔츠', '👔', 26, 45, array['office','casual']::text[], false, false, false, false, null, 310),
  ('top_polo', 'top', '카라 티셔츠(폴로)', '👕', 20, 28, array['office','casual']::text[], false, false, false, false, null, 320),
  ('top_longsleeve', 'top', '긴팔 티셔츠', '👕', 17, 23, array['casual','sporty']::text[], false, false, false, false, null, 330),
  ('top_shirt', 'top', '긴팔 셔츠·블라우스', '👔', 12, 23, array['office','casual']::text[], false, false, false, false, null, 340),
  ('top_knit_vest', 'top', '셔츠 + 니트 조끼', '🧶', 12, 18, array['office','casual']::text[], false, false, false, false, null, 350),
  ('top_knit_thin', 'top', '얇은 니트', '🧶', 12, 19, array['office','casual']::text[], false, false, false, false, null, 360),
  ('top_sweatshirt', 'top', '맨투맨', '👕', 10, 19, array['casual']::text[], false, false, false, false, null, 370),
  ('top_flannel', 'top', '플란넬·체크 셔츠', '👕', 9, 17, array['casual']::text[], false, false, false, false, null, 380),
  ('top_hoodie', 'top', '후드티', '🧥', 8, 19, array['sporty','casual']::text[], false, false, false, false, null, 390),
  ('top_knit', 'top', '도톰한 니트', '🧶', -30, 11, array['office','casual']::text[], false, false, false, false, null, 400),
  ('top_turtleneck', 'top', '터틀넥 니트', '🧣', -30, 8, array['office','casual']::text[], false, false, false, false, null, 410),
  ('top_fleece_mockneck', 'top', '기모 목폴라 티', '🧣', -20, 6, array['casual','office']::text[], false, false, false, false, null, 420),
  ('top_brushed', 'top', '기모 맨투맨·후드', '🧸', -30, 9, array['casual','sporty']::text[], false, false, false, false, null, 430),
  ('top_crop_tee', 'top', '크롭 티셔츠', '👕', 23, 40, array['casual']::text[], false, false, false, false, null, 440),
  ('top_short_knit', 'top', '반팔 니트', '🧶', 20, 27, array['office','casual']::text[], false, false, false, false, null, 450),
  ('top_three_quarter', 'top', '7부 티셔츠', '👕', 19, 25, array['casual']::text[], false, false, false, false, null, 460),
  ('top_henley', 'top', '헨리넥·레이어드 티', '👕', 15, 22, array['casual']::text[], false, false, false, false, null, 470),
  ('top_vneck_knit', 'top', '브이넥 니트', '🧶', 8, 16, array['office','casual']::text[], false, false, false, false, null, 480),
  ('top_cashmere', 'top', '캐시미어·울 니트', '🧶', -10, 10, array['office','casual']::text[], false, false, false, false, null, 490),
  ('top_halfzip', 'top', '하프집업 니트·맨투맨', '👕', 6, 15, array['casual','sporty']::text[], false, false, false, false, null, 500),
  ('top_training', 'top', '트레이닝 상의', '🏃', 10, 20, array['sporty']::text[], false, false, false, false, null, 510),
  ('top_fleece_shirt', 'top', '기모 셔츠', '👔', -5, 9, array['office','casual']::text[], false, false, false, false, null, 520),
  ('top_oxford', 'top', '옥스포드 셔츠', '👔', 14, 24, array['office','casual']::text[], false, false, false, false, null, 530),
  ('top_blouse_knit', 'top', '니트 블라우스', '👚', 10, 18, array['office']::text[], false, false, false, false, null, 540),
  ('top_heattech_layer', 'top', '발열 이너 + 셔츠', '👔', 0, 10, array['office']::text[], false, false, false, false, null, 550),
  ('op_sleeveless', 'onepiece', '민소매 원피스', '👗', 26, 45, array['casual']::text[], false, false, false, true, null, 560),
  ('op_linen', 'onepiece', '린넨 원피스', '👗', 24, 45, array['casual']::text[], false, false, false, true, null, 570),
  ('op_summer', 'onepiece', '반팔 원피스', '👗', 22, 40, array['casual','office']::text[], false, false, false, true, null, 580),
  ('op_jumpsuit', 'onepiece', '점프수트', '👗', 15, 26, array['casual']::text[], false, false, false, false, null, 590),
  ('op_shirt', 'onepiece', '셔츠 원피스', '👗', 15, 24, array['office','casual']::text[], false, false, false, true, null, 600),
  ('op_longsleeve', 'onepiece', '긴팔 원피스', '👗', 12, 21, array['office','casual']::text[], false, false, false, true, null, 610),
  ('op_knit', 'onepiece', '니트 원피스', '👗', -5, 13, array['office','casual']::text[], false, false, false, true, null, 620),
  ('op_wool', 'onepiece', '울·기모 원피스', '👗', -15, 6, array['office','casual']::text[], false, false, false, true, null, 630),
  ('op_knit_long', 'onepiece', '롱 니트 원피스', '👗', -8, 10, array['casual','office']::text[], false, false, false, true, null, 640),
  ('op_flower', 'onepiece', '플라워·쉬폰 원피스', '👗', 18, 28, array['casual']::text[], false, false, false, true, null, 650),
  ('op_corduroy', 'onepiece', '코듀로이·멜빵 원피스', '👗', 3, 14, array['casual']::text[], false, false, false, true, null, 660),
  ('op_tweed', 'onepiece', '트위드 원피스', '👗', 2, 13, array['office']::text[], false, false, false, true, null, 670),
  ('bottom_shorts', 'bottom', '반바지', '🩳', 26, 45, array['casual','sporty']::text[], false, false, false, false, null, 680),
  ('bottom_linen', 'bottom', '린넨 팬츠', '👖', 24, 45, array['office','casual']::text[], false, false, false, false, null, 690),
  ('bottom_cotton', 'bottom', '면바지', '👖', 15, 27, array['casual','office']::text[], false, false, false, false, null, 700),
  ('bottom_wide', 'bottom', '와이드 팬츠', '👖', 12, 26, array['casual','office']::text[], false, false, false, false, null, 710),
  ('bottom_slacks', 'bottom', '슬랙스', '👖', 5, 27, array['office']::text[], false, false, false, false, null, 720),
  ('bottom_jeans', 'bottom', '청바지', '👖', 5, 22, array['casual']::text[], false, false, false, false, null, 730),
  ('bottom_cargo', 'bottom', '카고 팬츠', '👖', 8, 22, array['casual','sporty']::text[], false, false, false, false, null, 740),
  ('bottom_jogger', 'bottom', '조거 팬츠', '🏃', 8, 25, array['sporty']::text[], false, false, false, false, null, 750),
  ('bottom_leggings', 'bottom', '레깅스', '🏃', 8, 22, array['sporty']::text[], false, false, false, false, null, 760),
  ('bottom_corduroy', 'bottom', '코듀로이 팬츠', '👖', -2, 14, array['casual']::text[], false, false, false, false, null, 770),
  ('bottom_wool_slacks', 'bottom', '울·기모 슬랙스', '👖', -30, 8, array['office']::text[], false, false, false, false, null, 780),
  ('bottom_brushed_jeans', 'bottom', '기모 청바지', '👖', -15, 6, array['casual']::text[], false, false, false, false, null, 790),
  ('bottom_brushed', 'bottom', '기모 바지', '👖', -30, 8, array['casual','sporty']::text[], false, false, false, false, null, 800),
  ('skirt_mini', 'bottom', '미니·플리츠 스커트', '👗', 14, 30, array['casual']::text[], false, false, false, true, null, 810),
  ('skirt_denim', 'bottom', '데님 스커트', '👗', 13, 26, array['casual']::text[], false, false, false, true, null, 820),
  ('skirt_h', 'bottom', 'H라인 스커트', '👗', 10, 24, array['office']::text[], false, false, false, true, null, 830),
  ('skirt_long', 'bottom', '롱 스커트', '👗', 16, 30, array['casual','office']::text[], false, false, true, true, null, 840),
  ('skirt_long_knit', 'bottom', '롱 니트 스커트', '👗', -5, 12, array['casual','office']::text[], false, false, false, true, null, 850),
  ('skirt_wool', 'bottom', '울·모직 스커트', '👗', -10, 12, array['office','casual']::text[], false, false, false, true, null, 860),
  ('bottom_bermuda', 'bottom', '버뮤다·5부 팬츠', '🩳', 22, 32, array['casual','office']::text[], false, false, false, false, null, 870),
  ('bottom_denim_shorts', 'bottom', '데님 반바지', '🩳', 25, 40, array['casual']::text[], false, false, false, false, null, 880),
  ('bottom_cropped', 'bottom', '7·9부 팬츠', '👖', 17, 28, array['office','casual']::text[], false, false, false, false, null, 890),
  ('bottom_chino', 'bottom', '치노 팬츠', '👖', 10, 24, array['casual','office']::text[], false, false, false, false, null, 900),
  ('bottom_banding', 'bottom', '밴딩 팬츠', '👖', 12, 26, array['casual','sporty']::text[], false, false, false, false, null, 910),
  ('bottom_training', 'bottom', '트레이닝 팬츠', '🏃', 5, 20, array['sporty','casual']::text[], false, false, false, false, null, 920),
  ('bottom_knit_pants', 'bottom', '니트 팬츠', '👖', 0, 12, array['casual']::text[], false, false, false, false, null, 930),
  ('bottom_fleece_leggings', 'bottom', '기모 레깅스(하의)', '🏃', -15, 6, array['sporty']::text[], false, false, false, false, null, 940),
  ('bottom_padded', 'bottom', '패딩 바지', '👖', -30, -5, array['sporty','casual']::text[], true, false, false, false, null, 950),
  ('skirt_tennis', 'bottom', '테니스·A라인 스커트', '👗', 16, 30, array['casual','sporty']::text[], false, false, false, true, null, 960),
  ('skirt_pleats_long', 'bottom', '플리츠 롱스커트', '👗', 13, 26, array['office','casual']::text[], false, false, false, true, null, 970),
  ('skirt_leather', 'bottom', '가죽 스커트', '👗', 3, 14, array['casual']::text[], false, false, false, true, null, 980),
  ('skirt_corduroy', 'bottom', '코듀로이 스커트', '👗', 2, 13, array['casual']::text[], false, false, false, true, null, 990),
  ('leg_nude', 'legwear', '살색 스타킹', '🦵', 14, 24, array['office','casual']::text[], false, false, false, false, null, 1000),
  ('leg_knee_socks', 'legwear', '니삭스·롱삭스', '🧦', 12, 20, array['casual']::text[], false, false, false, false, null, 1010),
  ('leg_black_sheer', 'legwear', '검정 스타킹(20~40D)', '🖤', 11, 20, array['office','casual']::text[], false, false, false, false, null, 1020),
  ('leg_black_opaque', 'legwear', '검정 불투명 스타킹(80D)', '🖤', 4, 14, array['office','casual']::text[], false, false, false, false, null, 1030),
  ('leg_nude_fleece', 'legwear', '살색 기모 스타킹', '🦵', -10, 8, array['office','casual']::text[], false, false, false, false, null, 1040),
  ('leg_black_fleece', 'legwear', '검정 기모 스타킹', '🖤', -15, 8, array['office','casual']::text[], false, false, false, false, null, 1050),
  ('leg_fleece_leggings', 'legwear', '기모 레깅스', '🖤', -20, 4, array['casual','sporty']::text[], false, false, false, false, null, 1060),
  ('leg_patterned', 'legwear', '패턴·컬러 스타킹', '🧦', 8, 18, array['casual']::text[], false, false, false, false, null, 1070),
  ('leg_black_tights_thick', 'legwear', '검정 두꺼운 타이즈(120D~)', '🖤', -3, 9, array['office','casual']::text[], false, false, false, false, null, 1080),
  ('shoes_sandal', 'shoes', '샌들', '🩴', 25, 45, array['casual','sporty']::text[], false, false, true, false, null, 1090),
  ('shoes_mule', 'shoes', '뮬·슬링백', '👡', 18, 32, array['office','casual']::text[], false, false, true, false, null, 1100),
  ('shoes_heels', 'shoes', '펌프스·힐', '👠', 10, 28, array['office']::text[], false, false, true, false, null, 1110),
  ('shoes_flats', 'shoes', '플랫슈즈·메리제인', '🥿', 8, 30, array['office','casual']::text[], false, false, true, false, null, 1120),
  ('shoes_sneakers', 'shoes', '스니커즈', '👟', -5, 30, array['casual']::text[], false, false, true, false, null, 1130),
  ('shoes_running', 'shoes', '러닝화', '👟', -5, 35, array['sporty']::text[], false, false, true, false, null, 1140),
  ('shoes_loafer', 'shoes', '로퍼·구두', '👞', 0, 35, array['office']::text[], false, false, true, false, null, 1150),
  ('shoes_ankle_boots', 'shoes', '앵클부츠', '👢', -3, 14, array['office','casual']::text[], false, false, false, false, null, 1160),
  ('shoes_boots', 'shoes', '워커·첼시 부츠', '🥾', -15, 8, array['casual','office']::text[], false, false, false, false, null, 1170),
  ('shoes_long_boots', 'shoes', '롱부츠', '👢', -10, 10, array['office','casual']::text[], false, false, false, false, null, 1180),
  ('shoes_winter_boots', 'shoes', '방한화·어그', '🥾', -30, -3, array['casual','sporty']::text[], false, false, true, false, null, 1190),
  ('shoes_waterproof', 'shoes', '방수 스니커즈(고어텍스)', '💧', -30, 30, array['casual','sporty','office']::text[], false, true, false, false, null, 1200),
  ('shoes_rain_boots', 'shoes', '레인부츠', '🌧️', -5, 45, array['casual','office']::text[], false, true, false, false, null, 1210),
  ('shoes_waterproof_boots', 'shoes', '방수 부츠(미끄럼 방지)', '❄️', -30, 10, array['casual','office','sporty']::text[], false, true, false, false, null, 1220),
  ('shoes_canvas', 'shoes', '캔버스화(컨버스)', '👟', 5, 28, array['casual']::text[], false, false, true, false, null, 1230),
  ('shoes_chunky', 'shoes', '어글리·청키 스니커즈', '👟', -5, 25, array['casual','sporty']::text[], false, false, true, false, null, 1240),
  ('shoes_derby', 'shoes', '더비·옥스포드 구두', '👞', -2, 25, array['office']::text[], false, false, true, false, null, 1250),
  ('shoes_boat', 'shoes', '보트슈즈', '👞', 15, 30, array['casual','office']::text[], false, false, true, false, null, 1260),
  ('shoes_slippers', 'shoes', '슬리퍼·쪼리', '🩴', 26, 45, array['casual']::text[], false, false, true, false, null, 1270),
  ('shoes_fur_slippers', 'shoes', '털 슬리퍼·퍼 로퍼', '🥿', -10, 8, array['casual']::text[], false, false, false, false, null, 1280),
  ('shoes_padded_boots', 'shoes', '패딩 부츠', '🥾', -30, 0, array['casual','sporty']::text[], false, true, false, false, null, 1290),
  ('shoes_trail', 'shoes', '트레킹화·등산화', '🥾', -15, 25, array['sporty']::text[], false, true, false, false, null, 1300),
  ('shoes_jelly', 'shoes', '젤리·크록스', '🩴', 20, 40, array['casual']::text[], false, true, false, false, null, 1310),
  ('extra_umbrella', 'extra', '우산', '☂️', -50, 50, '{}'::text[], false, false, false, false, 'rain', 1320),
  ('extra_folding_umbrella', 'extra', '접이식 우산', '🌂', -50, 50, '{}'::text[], false, false, false, false, 'maybe_rain', 1330),
  ('extra_heat_inner', 'extra', '발열 내의', '🔥', -50, 4, '{}'::text[], false, false, false, false, 'cold', 1340),
  ('extra_scarf', 'extra', '목도리', '🧣', -50, 5, '{}'::text[], false, false, false, false, 'cold', 1350),
  ('extra_gloves', 'extra', '장갑', '🧤', -50, 0, '{}'::text[], false, false, false, false, 'cold', 1360),
  ('extra_beanie', 'extra', '비니·귀마개', '🧢', -50, -5, '{}'::text[], false, false, false, false, 'cold', 1370),
  ('extra_hot_pack', 'extra', '핫팩', '♨️', -50, -8, '{}'::text[], false, false, false, false, 'cold', 1380),
  ('extra_sunscreen', 'extra', '선크림·모자', '🧴', 27, 50, '{}'::text[], false, false, false, false, 'hot', 1390),
  ('extra_ac_layer', 'extra', '냉방 대비 얇은 걸칠 것', '🧶', 28, 50, '{}'::text[], false, false, false, false, 'hot', 1400),
  ('extra_handfan', 'extra', '휴대용 선풍기', '🪭', 30, 50, '{}'::text[], false, false, false, false, 'hot', 1410),
  ('extra_light_layer', 'extra', '벗기 쉬운 얇은 이너', '🧅', -50, 50, '{}'::text[], false, false, false, false, 'layering', 1420)
on conflict (id) do update set
  slot = excluded.slot, name = excluded.name, emoji = excluded.emoji,
  min_temp = excluded.min_temp, max_temp = excluded.max_temp, styles = excluded.styles,
  windproof = excluded.windproof, waterproof = excluded.waterproof, avoid_when_wet = excluded.avoid_when_wet,
  needs_legwear = excluded.needs_legwear, rule = excluded.rule, sort = excluded.sort, updated_at = now();

alter table public.user_profiles
  add column if not exists skirt_ok boolean not null default false;

-- 0001의 '아우터 7종만 허용' 제약을 없앤다: 이제 아우터 목록은 clothing_items 가 기준 (블레이저·무스탕 등 새 아우터 저장 가능)
alter table public.user_profiles drop constraint if exists user_profiles_owned_outers_check;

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

-- 피드백: 추천된 스타킹도 '입은 옷'으로 기록, 입은 아우터는 '갖고 있는 아우터'에 추가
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
      v_cur || jsonb_build_object('n', coalesce((v_cur ->> 'n')::int, 0) + 1, 'shift', v_shift));
  end loop;

  update public.user_profiles
     set temp_offset = greatest(-6, least(6, temp_offset + v_delta)),
         item_stats  = v_stats,
         -- 등록 안 한 아우터를 실제로 입었다면 '갖고 있는 아우터'에 더한다 (아무것도 등록 안 했으면 그대로 = 전체에서 추천)
         owned_outers = case
           when v_worn_outer <> 'none' and cardinality(owned_outers) > 0 and not (v_worn_outer = any(owned_outers))
             and exists (select 1 from public.clothing_items where id = v_worn_outer and slot = 'outer')
           then owned_outers || v_worn_outer else owned_outers end
   where id = auth.uid()
  returning temp_offset into v_offset;

  return v_offset;
end $$;
grant execute on function public.submit_outfit_feedback(date, text, text, jsonb) to authenticated;

-- ===== 0007_swaps.sql =====
-- 0007: '오늘은 다른 걸로' — 추천 옷을 오늘만 바꾸고, 자주 건너뛰는 옷은 덜 추천
-- 여러 번 실행해도 안전합니다.

-- 오늘 바꾼 옷: {"bottom": "bottom_slacks", "shoes": "shoes_loafer"}
alter table public.outfit_feedback_logs
  add column if not exists swaps jsonb not null default '{}'::jsonb;

-- 오늘 추천의 한 칸을 다른 옷으로 바꾼다.
--  - 같은 날 같은 칸을 처음 바꿀 때만 원래 옷의 item_stats.skip 을 1 올린다
--    (자주 건너뛰는 옷은 점점 뒤로 밀리고, 실제로 입으면 다시 올라온다)
--  - 영구 제외('나 이거 없어')와 달리 다음 날엔 다시 추천될 수 있다
create or replace function public.swap_item(p_date date, p_slot text, p_from text, p_to text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid   uuid := auth.uid();
  v_swaps jsonb;
  v_first boolean;
  v_cur   jsonb;
begin
  if v_uid is null then raise exception 'not authenticated'; end if;
  if p_slot not in ('outer', 'top', 'bottom', 'legwear', 'shoes') then raise exception 'bad slot %', p_slot; end if;
  if p_to is null or not exists (select 1 from public.clothing_items where id = p_to and active) then
    raise exception 'unknown item %', p_to;
  end if;

  select swaps into v_swaps from public.outfit_feedback_logs where user_id = v_uid and date = p_date for update;
  if not found then raise exception 'no recommendation for %', p_date; end if;
  v_first := not (coalesce(v_swaps, '{}'::jsonb) ? p_slot);

  update public.outfit_feedback_logs
     set swaps = coalesce(swaps, '{}'::jsonb) || jsonb_build_object(p_slot, p_to)
   where user_id = v_uid and date = p_date
  returning swaps into v_swaps;

  if v_first and p_from is not null and p_from <> p_to then
    select coalesce(item_stats -> p_from, '{"n": 0, "shift": 0}'::jsonb) into v_cur
      from public.user_profiles where id = v_uid for update;
    update public.user_profiles
       set item_stats = jsonb_set(coalesce(item_stats, '{}'::jsonb), array[p_from],
             v_cur || jsonb_build_object('skip', coalesce((v_cur ->> 'skip')::int, 0) + 1))
     where id = v_uid;
  end if;
  return v_swaps;
end $$;
revoke all on function public.swap_item(date, text, text, text) from public;
grant execute on function public.swap_item(date, text, text, text) to authenticated;

-- ===== 0008_feedback_detail.sql =====
-- 0008: 피드백 세부 태그 + '바꾸기'를 체감온도와 함께 학습
--  - 추웠어 → 손발·목 시림(소품·기모 하의 ↑, 전체 보정 그대로) / 몸통이 추움(전체 보정 -1)
--  - 더웠어 → 실내·지하철이 더웠음(이너 얇게, 탈착 쉬운 조합 ↑) / 밖에서도 더움(전체 보정 +1)
--  - 바꾸기로 고른 옷은 그날 기준 체감을 item_stats.pt 에 기억해, 비슷한 체감인 날 먼저 추천
-- 0007 다음에 실행하세요. 여러 번 실행해도 안전합니다.

alter table public.user_profiles
  add column if not exists comfort jsonb not null default '{}'::jsonb;
alter table public.outfit_feedback_logs
  add column if not exists feedback_detail text;

drop function if exists public.submit_outfit_feedback(date, text, text, jsonb);
create or replace function public.submit_outfit_feedback(
  p_date date,
  p_feedback text,
  p_worn_outer text default null,
  p_worn jsonb default null,         -- {"outer": "...", "top": "...", "bottom": "...", "shoes": "..."} 다르게 입은 경우
  p_detail text default null         -- 추웠어: extremities(손발·목) / body(몸통)   더웠어: indoor(실내·지하철) / outdoor(밖에서도)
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
  v_comfort jsonb;
  v_local   boolean := (p_feedback = 'cold' and p_detail = 'extremities') or (p_feedback = 'hot' and p_detail = 'indoor');
begin
  if p_feedback not in ('ok', 'cold', 'hot') then
    raise exception 'invalid feedback %', p_feedback;
  end if;
  if p_detail is not null and p_detail not in ('extremities', 'body', 'indoor', 'outdoor') then
    raise exception 'invalid detail %', p_detail;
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
     set feedback = p_feedback, feedback_detail = p_detail, followed = v_followed, worn_outer = v_worn_outer, worn_items = v_worn
   where user_id = auth.uid() and date = p_date;

  -- 전체 보정값 (0003과 같은 규칙: 아우터를 더 얇게/두껍게 입었으면 결과를 감안)
  v_cmp := sign(public.outer_warmth(v_worn_outer) - public.outer_warmth(v_rec_outer));
  v_delta := case
    when v_cmp < 0 then case p_feedback when 'cold' then 0 else 1 end
    when v_cmp > 0 then case p_feedback when 'hot' then 0 else -1 end
    else case p_feedback when 'cold' then -1 when 'hot' then 1 else 0 end
  end;
  -- 손발·목만 시렸거나 실내만 더웠으면 전체 보정은 그대로 (소품·이너 쪽으로만 학습)
  if v_local then v_delta := 0; end if;

  -- 옷마다 학습
  select coalesce(item_stats, '{}'::jsonb) into v_stats from public.user_profiles where id = auth.uid() for update;
  for v_id in select value from jsonb_each_text(v_worn) loop
    continue when v_id = 'none';
    v_cur := coalesce(v_stats -> v_id, '{"n": 0, "shift": 0}'::jsonb);
    v_shift := coalesce((v_cur ->> 'shift')::double precision, 0);
    if v_id = v_worn_outer and v_cmp = 0 and not v_local then
      v_shift := greatest(-3, least(3, v_shift + case p_feedback when 'cold' then 0.5 when 'hot' then -0.5 else 0 end));
    end if;
    v_stats := jsonb_set(v_stats, array[v_id],
      v_cur || jsonb_build_object('n', coalesce((v_cur ->> 'n')::int, 0) + 1, 'shift', v_shift));
  end loop;

  -- 세부 태그: 손발·목 시림 → 장갑·목도리·기모 하의 ↑ / 실내가 더움 → 이너 얇게·탈착 쉬운 조합 ↑ (0~3, '딱 맞았어'면 조금씩 되돌림)
  select coalesce(comfort, '{}'::jsonb) into v_comfort from public.user_profiles where id = auth.uid();
  v_comfort := jsonb_build_object(
    'extremities', greatest(0, least(3, coalesce((v_comfort ->> 'extremities')::double precision, 0)
      + case when p_feedback = 'cold' and p_detail = 'extremities' then 1 when p_feedback = 'cold' then 0 else -0.5 end)),
    'indoor_hot', greatest(0, least(3, coalesce((v_comfort ->> 'indoor_hot')::double precision, 0)
      + case when p_feedback = 'hot' and p_detail = 'indoor' then 1 when p_feedback = 'hot' then 0 else -0.5 end)));

  update public.user_profiles
     set temp_offset = greatest(-6, least(6, temp_offset + v_delta)),
         comfort     = v_comfort,
         item_stats  = v_stats,
         -- 등록 안 한 아우터를 실제로 입었다면 '갖고 있는 아우터'에 더한다 (아무것도 등록 안 했으면 그대로 = 전체에서 추천)
         owned_outers = case
           when v_worn_outer <> 'none' and cardinality(owned_outers) > 0 and not (v_worn_outer = any(owned_outers))
             and exists (select 1 from public.clothing_items where id = v_worn_outer and slot = 'outer')
           then owned_outers || v_worn_outer else owned_outers end
   where id = auth.uid()
  returning temp_offset into v_offset;

  return v_offset;
end $$;
grant execute on function public.submit_outfit_feedback(date, text, text, jsonb, text) to authenticated;

create or replace function public.swap_item(p_date date, p_slot text, p_from text, p_to text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid   uuid := auth.uid();
  v_swaps jsonb;
  v_first boolean;
  v_cur   jsonb;
  v_temp  double precision;
  v_to    jsonb;
begin
  if v_uid is null then raise exception 'not authenticated'; end if;
  if p_slot not in ('outer', 'top', 'bottom', 'legwear', 'shoes') then raise exception 'bad slot %', p_slot; end if;
  if p_to is null or not exists (select 1 from public.clothing_items where id = p_to and active) then
    raise exception 'unknown item %', p_to;
  end if;

  select swaps, effective_temp into v_swaps, v_temp from public.outfit_feedback_logs where user_id = v_uid and date = p_date for update;
  if not found then raise exception 'no recommendation for %', p_date; end if;
  v_first := not (coalesce(v_swaps, '{}'::jsonb) ? p_slot);

  update public.outfit_feedback_logs
     set swaps = coalesce(swaps, '{}'::jsonb) || jsonb_build_object(p_slot, p_to)
   where user_id = v_uid and date = p_date
  returning swaps into v_swaps;

  if v_first and p_from is not null and p_from <> p_to then
    select coalesce(item_stats -> p_from, '{"n": 0, "shift": 0}'::jsonb) into v_cur
      from public.user_profiles where id = v_uid for update;
    update public.user_profiles
       set item_stats = jsonb_set(coalesce(item_stats, '{}'::jsonb), array[p_from],
             v_cur || jsonb_build_object('skip', coalesce((v_cur ->> 'skip')::int, 0) + 1))
     where id = v_uid;
  end if;
  -- 바꿔 고른 옷은 '그날 기준 체감'을 기억한다 (최근 6번) → 비슷한 체감인 날 먼저 추천
  if p_from is distinct from p_to and v_temp is not null then
    select coalesce(item_stats -> p_to, '{"n": 0, "shift": 0}'::jsonb) into v_to
      from public.user_profiles where id = v_uid for update;
    update public.user_profiles
       set item_stats = jsonb_set(coalesce(item_stats, '{}'::jsonb), array[p_to],
             v_to || jsonb_build_object('pt',
               (select coalesce(jsonb_agg(x order by i), '[]'::jsonb) from (
                  select x, i from jsonb_array_elements(coalesce(v_to -> 'pt', '[]'::jsonb) || to_jsonb(round(v_temp::numeric, 1))) with ordinality as t(x, i)
                  order by i desc limit 6) s)))
     where id = v_uid;
  end if;
  return v_swaps;
end $$;
revoke all on function public.swap_item(date, text, text, text) from public;
grant execute on function public.swap_item(date, text, text, text) to authenticated;

-- ===== 0009_today_items.sql =====
-- 0009: 오늘 직접 챙긴 것 · 추가한 것 · 오늘만 뺀 것
--  - today_items: {"extra_hot_pack": "add", "leg_knee_socks": "add", "extra_umbrella": "remove"}
--  - add: 추천에 없던 것도 오늘 코디에 넣는다(바지 안 니삭스 등), 피드백 때 '입은 옷'으로 학습
--  - remove: 오늘만 빼기 (영구 제외 '나 이거 없어'와 다름). 같은 날 처음 뺄 때만 skip +1
--  - "slot:outer|top|bottom|legwear|shoes": remove 면 오늘은 그 항목(줄) 자체를 뺀다 (여름엔 양말·스타킹 줄 없이 등)
-- 0008 다음에 실행하세요. 여러 번 실행해도 안전합니다.

alter table public.outfit_feedback_logs
  add column if not exists today_items jsonb not null default '{}'::jsonb;

create or replace function public.set_today_item(p_date date, p_item text, p_state text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid   uuid := auth.uid();
  v_items jsonb;
  v_prev  text;
  v_cur   jsonb;
begin
  if v_uid is null then raise exception 'not authenticated'; end if;
  if p_state not in ('add', 'remove', 'clear') then raise exception 'bad state %', p_state; end if;
  if p_item not in ('extra_mask', 'slot:outer', 'slot:top', 'slot:bottom', 'slot:legwear', 'slot:shoes') and not exists (select 1 from public.clothing_items where id = p_item and active) then
    raise exception 'unknown item %', p_item;
  end if;

  select coalesce(today_items, '{}'::jsonb) into v_items
    from public.outfit_feedback_logs where user_id = v_uid and date = p_date for update;
  if not found then raise exception 'no recommendation for %', p_date; end if;
  v_prev := v_items ->> p_item;

  v_items := case when p_state = 'clear' then v_items - p_item else v_items || jsonb_build_object(p_item, p_state) end;
  update public.outfit_feedback_logs set today_items = v_items where user_id = v_uid and date = p_date;

  if p_state = 'remove' and v_prev is distinct from 'remove' and p_item not like 'slot:%' then
    select coalesce(item_stats -> p_item, '{"n": 0, "shift": 0}'::jsonb) into v_cur
      from public.user_profiles where id = v_uid for update;
    update public.user_profiles
       set item_stats = jsonb_set(coalesce(item_stats, '{}'::jsonb), array[p_item],
             v_cur || jsonb_build_object('skip', coalesce((v_cur ->> 'skip')::int, 0) + 1))
     where id = v_uid;
  end if;
  return v_items;
end $$;
revoke all on function public.set_today_item(date, text, text) from public;
grant execute on function public.set_today_item(date, text, text) to authenticated;

-- 피드백: 0008 과 같고, 오늘 직접 챙긴 것도 입은 옷으로 센다
create or replace function public.submit_outfit_feedback(
  p_date date,
  p_feedback text,
  p_worn_outer text default null,
  p_worn jsonb default null,         -- {"outer": "...", "top": "...", "bottom": "...", "shoes": "..."} 다르게 입은 경우
  p_detail text default null         -- 추웠어: extremities(손발·목) / body(몸통)   더웠어: indoor(실내·지하철) / outdoor(밖에서도)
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
  v_comfort jsonb;
  v_added   jsonb;
  v_local   boolean := (p_feedback = 'cold' and p_detail = 'extremities') or (p_feedback = 'hot' and p_detail = 'indoor');
begin
  if p_feedback not in ('ok', 'cold', 'hot') then
    raise exception 'invalid feedback %', p_feedback;
  end if;
  if p_detail is not null and p_detail not in ('extremities', 'body', 'indoor', 'outdoor') then
    raise exception 'invalid detail %', p_detail;
  end if;

  select feedback, recommended_outfit, coalesce(today_items, '{}'::jsonb) into v_prev, v_rec, v_added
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
     set feedback = p_feedback, feedback_detail = p_detail, followed = v_followed, worn_outer = v_worn_outer, worn_items = v_worn
   where user_id = auth.uid() and date = p_date;

  -- 전체 보정값 (0003과 같은 규칙: 아우터를 더 얇게/두껍게 입었으면 결과를 감안)
  v_cmp := sign(public.outer_warmth(v_worn_outer) - public.outer_warmth(v_rec_outer));
  v_delta := case
    when v_cmp < 0 then case p_feedback when 'cold' then 0 else 1 end
    when v_cmp > 0 then case p_feedback when 'hot' then 0 else -1 end
    else case p_feedback when 'cold' then -1 when 'hot' then 1 else 0 end
  end;
  -- 손발·목만 시렸거나 실내만 더웠으면 전체 보정은 그대로 (소품·이너 쪽으로만 학습)
  if v_local then v_delta := 0; end if;

  -- 옷마다 학습
  select coalesce(item_stats, '{}'::jsonb) into v_stats from public.user_profiles where id = auth.uid() for update;
  for v_id in select value from jsonb_each_text(v_worn) loop
    continue when v_id = 'none';
    v_cur := coalesce(v_stats -> v_id, '{"n": 0, "shift": 0}'::jsonb);
    v_shift := coalesce((v_cur ->> 'shift')::double precision, 0);
    if v_id = v_worn_outer and v_cmp = 0 and not v_local then
      v_shift := greatest(-3, least(3, v_shift + case p_feedback when 'cold' then 0.5 when 'hot' then -0.5 else 0 end));
    end if;
    v_stats := jsonb_set(v_stats, array[v_id],
      v_cur || jsonb_build_object('n', coalesce((v_cur ->> 'n')::int, 0) + 1, 'shift', v_shift));
  end loop;

  -- 오늘 직접 챙긴·추가한 것(니삭스, 핫팩 등)도 '입은 옷'으로 센다 → 자주 챙기는 건 더 일찍 추천
  for v_id in select key from jsonb_each_text(v_added) where value = 'add' loop
    continue when v_worn ? v_id or exists (select 1 from jsonb_each_text(v_worn) w where w.value = v_id);
    v_cur := coalesce(v_stats -> v_id, '{"n": 0, "shift": 0}'::jsonb);
    v_stats := jsonb_set(v_stats, array[v_id], v_cur || jsonb_build_object('n', coalesce((v_cur ->> 'n')::int, 0) + 1));
  end loop;

  -- 세부 태그: 손발·목 시림 → 장갑·목도리·기모 하의 ↑ / 실내가 더움 → 이너 얇게·탈착 쉬운 조합 ↑ (0~3, '딱 맞았어'면 조금씩 되돌림)
  select coalesce(comfort, '{}'::jsonb) into v_comfort from public.user_profiles where id = auth.uid();
  v_comfort := jsonb_build_object(
    'extremities', greatest(0, least(3, coalesce((v_comfort ->> 'extremities')::double precision, 0)
      + case when p_feedback = 'cold' and p_detail = 'extremities' then 1 when p_feedback = 'cold' then 0 else -0.5 end)),
    'indoor_hot', greatest(0, least(3, coalesce((v_comfort ->> 'indoor_hot')::double precision, 0)
      + case when p_feedback = 'hot' and p_detail = 'indoor' then 1 when p_feedback = 'hot' then 0 else -0.5 end)));

  update public.user_profiles
     set temp_offset = greatest(-6, least(6, temp_offset + v_delta)),
         comfort     = v_comfort,
         item_stats  = v_stats,
         -- 등록 안 한 아우터를 실제로 입었다면 '갖고 있는 아우터'에 더한다 (아무것도 등록 안 했으면 그대로 = 전체에서 추천)
         owned_outers = case
           when v_worn_outer <> 'none' and cardinality(owned_outers) > 0 and not (v_worn_outer = any(owned_outers))
             and exists (select 1 from public.clothing_items where id = v_worn_outer and slot = 'outer')
           then owned_outers || v_worn_outer else owned_outers end
   where id = auth.uid()
  returning temp_offset into v_offset;

  return v_offset;
end $$;
grant execute on function public.submit_outfit_feedback(date, text, text, jsonb, text) to authenticated;
