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
