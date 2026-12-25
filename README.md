# 뭐입지 ⛅ (Weather than Yesterday)

오늘 날씨를 **어제 같은 시간대**와 비교해서 체감 차이를 알려주고, 사진 없이 **적게 묻고 소거법으로 좁혀서** 옷차림을 추천하는 PWA.

Next.js 16 (App Router, Proxy) · Tailwind CSS v4 · Supabase (Auth + Postgres + RLS) · 기상청 공공데이터 API

## 빠른 시작

```bash
npm install
cp .env.example .env.local   # 값 채우기
npm run dev
```

1. [Supabase](https://supabase.com)에서 프로젝트를 만들고 **SQL Editor**에서 `supabase/migrations/`의 파일을 번호 순서대로 실행 (`0001_init.sql` → `0002_grants.sql` → `0003_personalization.sql` → … → `0006_clothing_catalog.sql`). 이미 0001·0002를 실행한 프로젝트는 `supabase/upgrade_latest.sql` 하나만 실행해도 됩니다.. 0002가 없으면 로그인 후 `permission denied for table` 오류가 납니다.
2. Project Settings → API에서 URL, anon(publishable) key, service role key를 `.env.local`에 입력.
3. Authentication → URL Configuration의 Site URL을 배포 주소로 설정. 이메일 확인을 켜 두면 확인 메일의 링크가 `/auth/confirm`으로 들어옴.
4. (선택) 구글 로그인: Google Cloud Console에서 OAuth 클라이언트(웹 애플리케이션)를 만들고, 승인된 리디렉션 URI에 `https://<project-ref>.supabase.co/auth/v1/callback`을 넣는다. 발급된 Client ID/Secret을 Supabase → Authentication → Sign In / Providers → Google에 입력. Redirect URLs에는 `https://<배포주소>/**`와 `http://localhost:3000/**`가 있어야 `/auth/callback`으로 돌아온다.
5. `KMA_SERVICE_KEY`에는 공공데이터포털 **일반 인증키**(단기예보·ASOS 시간자료 공용)를 입력.

| 명령 | 설명 |
| --- | --- |
| `npm run dev` | 개발 서버 |
| `npm run build && npm start` | 프로덕션 빌드 (서비스워커는 프로덕션에서만 등록) |
| `npm test` | 추천 엔진·격자 변환·파싱 단위 테스트 (vitest) |

## 게스트 체험 (로그인 없이 테스트)

`/try` 로 들어오면 익명 계정이 만들어져 바로 온보딩부터 쓸 수 있습니다 (로그인 화면엔 링크 없음).

- 먼저 Supabase → Authentication → Sign In / Providers 에서 **Allow anonymous sign-ins** 를 켭니다.
- 같은 브라우저로 다시 열면 그 게스트로 이어서, `/try?new=1` (또는 설정 화면의 "처음부터 다시") 이면 새 게스트로 시작합니다.
- 이미 실제 계정으로 로그인돼 있으면 로그아웃시키지 않고 메인으로 보냅니다.
- 게스트도 RLS 로 자기 데이터만 읽고 씁니다. 쌓인 익명 사용자는 Authentication → Users 에서 지우면 됩니다.

## 구조

```
supabase/migrations/0001_init.sql   테이블 3개 + RLS + RPC(exclude_item, restore_item, submit_outfit_feedback)
src/lib/weather/
  grid.ts        위경도 → 기상청 격자(nx, ny) 변환
  kma.ts         단기예보(getVilageFcst) / ASOS 시간자료(getWthrDataList) 호출·파싱
  feelsLike.ts   기상청 체감온도식 (겨울 풍속 / 여름 습구온도)
  summary.ts     외출 시간대 요약, '어제보다 체감 -4°C, 바람 강함' 브리핑
  service.ts     daily_weather_cache 우선 조회 → 없으면 API 호출 후 저장
  stations.ts    주요 ASOS 지점 (어제 캐시가 없을 때 가장 가까운 지점 관측값 사용)
src/lib/recommend/
  catalog.ts     아우터·상의·하의·신발·소품 카탈로그 (적정 체감온도 범위, 스타일, 방풍/방수)
  engine.ts      추천 엔진 (순수 함수)
src/app/api/today/route.ts   메인 화면 데이터 API
src/app/{login,onboarding,settings}/  화면
src/components/home/          피드백 카드 · 비교 브리핑 · 추천 코디 카드
src/proxy.ts                  Supabase 세션 갱신 + 비로그인 리다이렉트
```

## 옷 카탈로그 (DB)

추천 후보는 Supabase `clothing_items` 테이블에서 읽는다 (10분 캐시, DB에 닿지 못하면 같은 내용의 기본 목록).
Table Editor에서 행을 추가·수정하면 바로 추천에 반영된다.

| 컬럼 | 뜻 |
| --- | --- |
| `slot` | outer, top, bottom, onepiece, legwear(스타킹), shoes, extra(챙길 것) |
| `min_temp`, `max_temp` | 어울리는 개인 체감온도 범위 (°C) |
| `styles` | office / casual / sporty, 비우면 모든 스타일 |
| `needs_legwear` | 치마·원피스: 날씨에 맞는 스타킹을 같이 추천 (24°C 이상은 맨다리) |
| `windproof`, `waterproof`, `avoid_when_wet` | 강풍·비 예외 규칙용 |
| `rule` | 챙길 것의 조건: rain, maybe_rain, cold, hot, layering |
| `active` | false 로 두면 추천에서 빠짐 |

기본 목록은 `src/lib/recommend/catalog-seed.json`이 원본이고, `npm run catalog:sql`로 `0006` 마이그레이션과 `upgrade_latest.sql`을 다시 만든다.
'원피스·치마도 입어요'를 켠 사람은 날짜마다 정해지는 '치마 데이'(약 45%, -5°C 아래는 25%)에 치마나 원피스를 추천받는다.
비슷한 점수의 옷은 날짜마다 돌아가며 추천한다 (같은 날엔 같은 추천).

## 추천 로직 요약

1. 외출 시간대(출근/퇴근)에 걸치는 정시 예보만 뽑는다. 예: `07:30-08:30` → 07시, 08시.
2. 시간대별 평균 **체감온도**(기온·풍속·습도)를 구하고, **개인 보정**을 더한다:
   `개인 체감 = 체감온도 + 성향 보정(-2/0/+2) + temp_offset(피드백으로 학습)`
3. 두 시간대 중 **더 추운 쪽**을 기준으로 슬롯마다 후보 점수를 매긴다. 적정 범위에서 벗어나면 벌점을 주고, 너무 얇은 쪽에는 더 큰 벌점을 준다.
4. **소거법**: 보유하지 않은 아우터와 `excluded_items`는 후보에서 뺀다.
5. 예외 규칙
   - 비/눈 → 방수 신발, 어두운 하의, 우산 (눈이면 미끄럼 방지 부츠)
   - 풍속 7m/s 이상 → 방풍 아우터(자켓/트렌치, 패딩류) 우선
   - 출퇴근 체감 차 8°C 이상 → 레이어링 (상의는 중간 온도 기준, 아우터는 추운 시간대 기준)

## 어제 데이터 확보 전략

- 앱을 열 때마다 오늘 예보를 `daily_weather_cache(date, region_code=nx_ny)`에 저장한다(3시간 TTL). 그래서 **다음 날에는 이 캐시가 '어제 동시간대' 데이터가 된다**.
- 어제 캐시가 없으면(첫날, 새 지역) 가장 가까운 ASOS 지점의 **어제 관측값**을 불러와 캐시한다.
- 오늘 예보는 전날 23시 발표를 바탕에 깔고 최신 발표로 덮어쓴다. 저녁에 열어도 오전 시간대 값이 빠지지 않는다.

## 점진적 개인화 루프

- **나 이거 없어** → `exclude_item` RPC로 `excluded_items`에 추가되고, 즉시 재추천한다. 설정 화면에서 되돌릴 수 있다.
- **어제(퇴근 뒤엔 오늘) 추천 어땠나요?** → `submit_outfit_feedback` RPC. 좀 추웠어는 -1°C, 좀 더웠어는 +1°C, 범위는 ±6°C. 하루에 한 번만 반영된다.
- **다르게 입었어** → 실제로 입은 아우터가 추천과 다르면 추천과 비교해 보정한다. 추천보다 얇게 입고 추웠거나 두껍게 입고 더웠으면 당연한 결과라 그대로 두고, 얇게 입고도 괜찮았으면 +1°C, 두껍게 입고도 괜찮거나 추웠으면 -1°C.
- **바깥에 있는 시간** (10분 이하/30분/1시간/3시간 이상) → 추운 날 +2/0/-1/-2°C, 25°C 이상인 날 0/0/+1/+2°C로 체감을 보정한다.
- **입은 옷으로 학습** → 피드백 때 '다르게 입었어'에서 바꿔 입은 옷만 고치면, 입은 옷이 `item_stats`에 쌓인다.
  - 자주 입은 옷은 비슷한 후보 중 먼저 추천한다 (온도가 안 맞으면 고르지 않음).
  - 추천과 같은 두께의 아우터를 입고 추웠으면 그 옷의 적정 온도를 +0.5°C, 더웠으면 -0.5°C 옮긴다 (±3). '내 울코트는 얇은 편' 같은 차이를 옷마다 따로 학습한다.
  - 설정 → 학습된 개인화에서 알게 된 옷을 보고 하나씩 잊게 할 수 있다.
- **처음 2주** → 첫 실행 때 안내 화면으로 알려 주고, 추천 카드에 '알아가는 중 n/14일'을 보여 준다.

## 퇴근 후 피드백 알림 (웹 푸시)

1. Vercel 환경변수에 `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `CRON_SECRET`을 넣고 다시 배포한다. 키는 `npx web-push generate-vapid-keys`로 만든다.
2. Supabase SQL Editor에서 `supabase/push_cron.sql`의 `<CRON_SECRET>`을 바꿔 실행한다. pg_cron이 15분마다 `/api/push/dispatch`를 호출한다.
3. 앱 설정 → 알림에서 켠다. iPhone은 홈 화면에 추가한 앱(iOS 16.4+)에서만 켤 수 있다.

퇴근 시간대가 끝난 뒤 3시간 안(밤 11시 전)에, 오늘 추천을 받았고 아직 답하지 않은 사람에게 하루 한 번 보낸다.

## 초미세먼지 (선택)

공공데이터포털에서 **한국환경공단_에어코리아_대기오염정보**를 활용신청하면 기상청과 같은 인증키로 PM2.5가 연동됩니다
(다른 키를 쓰려면 `AIRKOREA_SERVICE_KEY`). '나쁨' 이상이면 챙길 것에 마스크가 붙고, 신청 전에는 조용히 건너뜁니다.
