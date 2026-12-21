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
