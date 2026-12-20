import { NextResponse, type NextRequest } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";

/**
 * OAuth(구글) 로그인 후 돌아오는 곳: /auth/callback?code=...
 * code를 세션으로 교환한 뒤 메인으로 보낸다. 온보딩 전이면 메인이 /onboarding 으로 보낸다.
 */
export async function GET(req: NextRequest) {
  const code = req.nextUrl.searchParams.get("code");
  const target = req.nextUrl.clone();
  target.search = "";

  if (code) {
    const supabase = await supabaseServer();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      target.pathname = "/";
      return NextResponse.redirect(target);
    }
  }
  target.pathname = "/login";
  target.searchParams.set("error", "oauth_failed");
  return NextResponse.redirect(target);
}
