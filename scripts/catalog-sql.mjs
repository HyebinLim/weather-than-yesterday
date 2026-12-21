// src/lib/recommend/catalog-seed.json → supabase/migrations/0006_clothing_catalog.sql
// 사용: npm run catalog:sql
import fs from "node:fs";

const rows = JSON.parse(fs.readFileSync(new URL("../src/lib/recommend/catalog-seed.json", import.meta.url), "utf8"));
const q = (v) => (v == null ? "null" : `'${String(v).replaceAll("'", "''")}'`);
const arr = (a) => (a?.length ? `array[${a.map(q).join(",")}]::text[]` : "'{}'::text[]");
const values = rows
  .map(
    (r) =>
      `  (${[q(r.id), q(r.slot), q(r.name), q(r.emoji), r.min_temp, r.max_temp, arr(r.styles), !!r.windproof, !!r.waterproof, !!r.avoid_when_wet, !!r.needs_legwear, q(r.rule), r.sort].join(", ")})`,
  )
  .join(",\n");

const sql = `-- ============================================================================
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
${values}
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
`;

// 피드백 함수: 0005 와 같고, 추천에 스타킹(legwear)을 포함
const fb = fs
  .readFileSync(new URL("../supabase/migrations/0005_learn_from_worn.sql", import.meta.url), "utf8")
  .match(/create or replace function public\.submit_outfit_feedback[\s\S]*?end \$\$;\n/)[0]
  .replace(
    "    'shoes',  v_rec -> 'shoes'  ->> 'id'));",
    "    'shoes',  v_rec -> 'shoes'  ->> 'id',\n    'legwear', v_rec -> 'legwear' ->> 'id'));",
  );
const fb2 = fb.replace(
  "         item_stats  = v_stats\n",
  "         item_stats  = v_stats,\n" +
    "         -- 등록 안 한 아우터를 실제로 입었다면 '갖고 있는 아우터'에 더한다 (아무것도 등록 안 했으면 그대로 = 전체에서 추천)\n" +
    "         owned_outers = case\n" +
    "           when v_worn_outer <> 'none' and cardinality(owned_outers) > 0 and not (v_worn_outer = any(owned_outers))\n" +
    "             and exists (select 1 from public.clothing_items where id = v_worn_outer and slot = 'outer')\n" +
    "           then owned_outers || v_worn_outer else owned_outers end\n",
);
// '오늘은 다른 걸로' 건너뛴 횟수(skip)는 입어도 지우지 않는다 (0007)
const fb3 = fb2.replace(
  "      jsonb_build_object('n', coalesce((v_cur ->> 'n')::int, 0) + 1, 'shift', v_shift));",
  "      v_cur || jsonb_build_object('n', coalesce((v_cur ->> 'n')::int, 0) + 1, 'shift', v_shift));",
);
if (!fb.includes("'legwear'") || fb2 === fb || fb3 === fb2) throw new Error("feedback function patch failed");

fs.writeFileSync(
  new URL("../supabase/migrations/0006_clothing_catalog.sql", import.meta.url),
  sql + "\n-- 피드백: 추천된 스타킹도 '입은 옷'으로 기록, 입은 아우터는 '갖고 있는 아우터'에 추가\n" + fb3 + "grant execute on function public.submit_outfit_feedback(date, text, text, jsonb) to authenticated;\n",
);
console.log(`wrote 0006_clothing_catalog.sql (${rows.length} items)`);

// 휴대폰에서 한 번에 복사해 실행할 수 있게 0003 이후를 합친 파일
const dir = new URL("../supabase/migrations/", import.meta.url);
const parts = fs.readdirSync(dir).filter((f) => f >= "0003" && f.endsWith(".sql")).sort();
fs.writeFileSync(
  new URL("../supabase/upgrade_latest.sql", import.meta.url),
  `-- ${parts.join(" + ")} 합본 (0001, 0002 를 실행한 프로젝트용). 여러 번 실행해도 안전합니다.\n` +
    parts.map((f) => `\n-- ===== ${f} =====\n` + fs.readFileSync(new URL(f, dir), "utf8")).join(""),
);
console.log(`wrote upgrade_latest.sql (${parts.join(", ")})`);
