"use client";
import { useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";

const VAPID_PUBLIC = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;

type State = "loading" | "unsupported" | "ios-install" | "not-configured" | "denied" | "off" | "on";

function b64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

async function detect(): Promise<State> {
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
  const standalone = window.matchMedia("(display-mode: standalone)").matches;
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
    return ios && !standalone ? "ios-install" : "unsupported";
  }
  if (!VAPID_PUBLIC) return "not-configured";
  if (Notification.permission === "denied") return "denied";
  const reg = await navigator.serviceWorker.ready;
  return (await reg.pushManager.getSubscription()) ? "on" : "off";
}

/** 퇴근 시간대가 끝나면 "오늘 옷 어땠어요?" 알림 받기 */
export function PushToggle() {
  const [state, setState] = useState<State>("loading");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    detect().then((s) => alive && setState(s));
    return () => {
      alive = false;
    };
  }, []);

  async function turnOn() {
    setBusy(true);
    setMsg(null);
    try {
      if ((await Notification.requestPermission()) !== "granted") return setState("denied");
      const reg = await navigator.serviceWorker.ready;
      const sub =
        (await reg.pushManager.getSubscription()) ??
        (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(VAPID_PUBLIC!) }));
      const j = sub.toJSON();
      const supabase = supabaseBrowser();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return;
      const { error } = await supabase.from("push_subscriptions").upsert({
        endpoint: sub.endpoint,
        user_id: user.id,
        p256dh: j.keys?.p256dh ?? "",
        auth: j.keys?.auth ?? "",
      });
      if (error) {
        await sub.unsubscribe();
        return setMsg("저장하지 못했어요. 잠시 뒤 다시 시도해 주세요.");
      }
      setState("on");
    } catch {
      setMsg("알림을 켜지 못했어요.");
    } finally {
      setBusy(false);
    }
  }

  async function turnOff() {
    setBusy(true);
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (sub) {
      await supabaseBrowser().from("push_subscriptions").delete().eq("endpoint", sub.endpoint);
      await sub.unsubscribe();
    }
    setState("off");
    setBusy(false);
  }

  const note: Partial<Record<State, string>> = {
    loading: "확인 중…",
    unsupported: "이 브라우저는 알림을 지원하지 않아요.",
    "ios-install": "iPhone은 홈 화면에 추가한 앱에서만 알림을 켤 수 있어요. 공유 → 홈 화면에 추가 후 그 앱에서 켜 주세요.",
    "not-configured": "알림 기능을 준비 중이에요.",
    denied: "알림이 차단돼 있어요. 휴대폰 설정에서 이 앱의 알림을 허용해 주세요.",
  };

  return (
    <div>
      <div className="flex items-center justify-between gap-3 text-sm">
        <div>
          <div className="font-medium">퇴근 후 피드백 알림</div>
          <div className="text-xs text-slate-500 dark:text-slate-400">퇴근 시간이 끝나면 &ldquo;오늘 옷 어땠어요?&rdquo;를 물어봐요</div>
        </div>
        {(state === "on" || state === "off") && (
          <button
            type="button"
            role="switch"
            aria-checked={state === "on"}
            disabled={busy}
            onClick={state === "on" ? turnOff : turnOn}
            className={`relative h-7 w-12 shrink-0 rounded-full transition ${state === "on" ? "bg-blue-600" : "bg-slate-300 dark:bg-slate-700"} disabled:opacity-50`}
          >
            <span className={`absolute top-0.5 size-6 rounded-full bg-white shadow transition-all ${state === "on" ? "left-[22px]" : "left-0.5"}`} />
          </button>
        )}
      </div>
      {note[state] && <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">{note[state]}</p>}
      {msg && <p className="mt-2 text-xs text-rose-600 dark:text-rose-400">{msg}</p>}
    </div>
  );
}
