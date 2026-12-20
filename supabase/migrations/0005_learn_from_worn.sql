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
