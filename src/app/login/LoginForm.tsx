"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";

const ERROR_TEXT: Record<string, string> = {
  oauth_failed: "구글 로그인에 실패했어요. 다시 시도해 주세요.",
  confirm_failed: "메일 인증 링크가 만료됐거나 잘못됐어요.",
  guest_disabled: "게스트 체험을 시작하지 못했어요. 관리자가 익명 로그인을 켜야 해요.",
};

export function LoginForm({ initialError }: { initialError?: string }) {
  const router = useRouter();
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: "error" | "info"; text: string } | null>(
    initialError && ERROR_TEXT[initialError] ? { kind: "error", text: ERROR_TEXT[initialError] } : null,
  );

  async function signInWithGoogle() {
    setBusy(true);
    setMessage(null);
    const { error } = await supabaseBrowser().auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: `${location.origin}/auth/callback` },
    });
    // 성공하면 구글 로그인 페이지로 이동하므로 여기까지 오는 건 실패한 경우뿐
    if (error) {
      setBusy(false);
      setMessage({ kind: "error", text: "구글 로그인을 시작하지 못했어요. 잠시 후 다시 시도해 주세요." });
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    const supabase = supabaseBrowser();
    try {
      if (mode === "signup") {
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: { emailRedirectTo: `${location.origin}/auth/confirm` },
        });
        if (error) throw error;
        if (data.session) router.replace("/onboarding");
        else setMessage({ kind: "info", text: "확인 메일을 보냈어요. 메일의 링크를 누르면 바로 시작돼요." });
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        router.replace("/");
        router.refresh();
      }
    } catch (err) {
      const msg = (err as Error).message;
      setMessage({
        kind: "error",
        text: msg.includes("Invalid login") ? "이메일 또는 비밀번호가 맞지 않아요." : msg,
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3 rounded-3xl bg-white dark:bg-slate-900 p-5 shadow-sm">
      <button
        type="button"
        onClick={signInWithGoogle}
        disabled={busy}
        className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 py-3 font-semibold text-slate-700 dark:text-slate-200 transition active:scale-[.98] disabled:opacity-50"
      >
        <GoogleLogo />
        Google로 계속하기
      </button>
      <div className="flex items-center gap-3 py-1 text-xs text-slate-400">
        <span className="h-px flex-1 bg-slate-200 dark:bg-slate-700" />
        또는 이메일로
        <span className="h-px flex-1 bg-slate-200 dark:bg-slate-700" />
      </div>
      <div className="mb-2 grid grid-cols-2 rounded-xl bg-slate-100 dark:bg-slate-800 p-1 text-sm font-medium">
        {(["login", "signup"] as const).map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => setMode(m)}
            className={`rounded-lg py-2 transition ${mode === m ? "bg-white shadow-sm dark:bg-slate-700" : "text-slate-500 dark:text-slate-400"}`}
          >
            {m === "login" ? "로그인" : "회원가입"}
          </button>
        ))}
      </div>
      <input
        type="email"
        required
        autoComplete="email"
        placeholder="이메일"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800"
      />
      <input
        type="password"
        required
        minLength={6}
        autoComplete={mode === "login" ? "current-password" : "new-password"}
        placeholder="비밀번호 (6자 이상)"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800"
      />
      {message && (
        <p className={`text-sm ${message.kind ==="error" ? "text-rose-600 dark:text-rose-400" : "text-blue-700 dark:text-blue-300"}`}>{message.text}</p>
      )}
      <button
        disabled={busy}
        className="w-full rounded-xl bg-blue-600 py-3 font-semibold text-white transition active:scale-[.98] disabled:opacity-50"
      >
        {busy ? "잠시만요…" : mode === "login" ? "로그인" : "가입하고 시작하기"}
      </button>
      <a
        href="/try"
        className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-amber-50 py-3 text-sm font-semibold text-amber-800 transition active:scale-[.98] dark:bg-amber-500/10 dark:text-amber-200"
      >
        👀 로그인 없이 둘러보기
      </a>
    </form>
  );
}

function GoogleLogo() {
  return (
    <svg viewBox="0 0 48 48" className="size-5" aria-hidden>
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}
