import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { SUPABASE_URL } from "./env";

let admin: SupabaseClient | null | undefined;

/**
 * service role 클라이언트 — daily_weather_cache 쓰기 전용. 절대 클라이언트 번들에 import 하지 말 것.
 * 키가 없으면 null (캐시 없이 매번 기상청 API 호출).
 */
export function supabaseAdmin(): SupabaseClient | null {
  if (admin !== undefined) return admin;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SECRET_KEY;
  admin = SUPABASE_URL && key ? createClient(SUPABASE_URL, key, { auth: { persistSession: false } }) : null;
  return admin;
}
