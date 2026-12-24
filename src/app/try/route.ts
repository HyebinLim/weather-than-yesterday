import { NextResponse, type NextRequest } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";

/**
 * 게스트 체험 주소: /try
 * 로그인 없이 익명 계정을 만들어 바로 쓰게 한다 (테스트·데모용, 로그인 화면엔 링크 없음).
 *  - 이미 게스트면 그 게스트로 계속 (?new=1 이면 새 게스트로 처음부터)
 *  - 이미 실제 계정으로 로그인돼 있으면 그대로 메인으로 (내 계정이 로그아웃되지 않게)
 * Supabase → Authentication → Sign In / Providers 에서 "Allow anonymous sign-ins" 를 켜야 한다.
 */
export async function GET(req: NextRequest) {
  const target = req.nextUrl.clone();
  target.search = "";
  target.pathname = "/";

  const supabase = await supabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const fresh = req.nextUrl.searchParams.get("new") === "1";

  if (user && !user.is_anonymous) return NextResponse.redirect(target);
  if (user && !fresh) return NextResponse.redirect(target);
  if (user) await supabase.auth.signOut();

  const { error } = await supabase.auth.signInAnonymously();
  if (error) {
    target.pathname = "/login";
    target.searchParams.set("error", "guest_disabled");
    return NextResponse.redirect(target);
  }
  // 새 게스트는 온보딩 전이라 메인이 /onboarding 으로 보낸다
  return NextResponse.redirect(target);
}
