"use client";
import { useState } from "react";
import { ProfileForm } from "./ProfileForm";

const POINTS = [
  { icon: "🌡️", title: "어제보다 몇 도?", text: "매일 아침, 어제 같은 시간보다 얼마나 춥고 더운지 한 줄로 알려 드려요." },
  { icon: "👕", title: "오늘 뭐 입지?", text: "그 날씨에 맞는 옷을 골라 드려요. 처음엔 '보통 사람' 기준이에요." },
  {
    icon: "🤝",
    title: "2주면 친해져요",
    text: "퇴근 후 \u201c딱 맞았어 / 추웠어\u201d와 실제로 입은 옷을 한 번씩만 알려 주세요. 2주쯤 지나면 내 체질, 내 옷, 내 스타일에 맞춰 추천해요.",
  },
  { icon: "📸", title: "사진도, 옷장 등록도 필요 없어요", text: "알려 주신 옷만으로 조금씩 알아갈게요." },
];

export function OnboardingFlow() {
  const [step, setStep] = useState<"intro" | "form">("intro");

  if (step === "intro") {
    return (
      <main className="flex min-h-[calc(100dvh-3rem)] flex-col">
        <header className="mt-6">
          <div className="grid size-14 place-items-center rounded-2xl bg-gradient-to-b from-blue-400 to-blue-600 text-3xl shadow-lg shadow-blue-500/30">
            ⛅
          </div>
          <h1 className="mt-5 text-2xl font-bold leading-snug">
            반가워요, 뭐입지예요 👋
          </h1>
          <p className="mt-1 text-slate-500 dark:text-slate-400">이렇게 도와드릴게요</p>
        </header>

        <ol className="mt-6 space-y-3">
          {POINTS.map((p) => (
            <li key={p.title} className="flex gap-3 rounded-3xl bg-white p-4 shadow-sm dark:bg-slate-900">
              <span className="text-2xl leading-none" aria-hidden>
                {p.icon}
              </span>
              <div>
                <div className="font-semibold">{p.title}</div>
                <p className="mt-0.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300 [word-break:keep-all]">{p.text}</p>
              </div>
            </li>
          ))}
        </ol>

        <div className="mt-auto pt-6 pb-2">
          <button
            type="button"
            onClick={() => {
              setStep("form");
              window.scrollTo(0, 0);
            }}
            className="w-full rounded-2xl bg-blue-600 py-4 text-lg font-semibold text-white shadow-lg shadow-blue-600/30 transition active:scale-[.98]"
          >
            시작하기
          </button>
          <p className="mt-2 text-center text-xs text-slate-400">설정은 15초면 끝나요</p>
        </div>
      </main>
    );
  }

  return (
    <main>
      <header className="mb-5 mt-2">
        <p className="text-sm font-medium text-blue-600 dark:text-blue-400">15초면 끝나요</p>
        <h1 className="mt-1 text-2xl font-bold leading-snug">
          딱 4가지만 알려주세요.
          <br />
          나머지는 매일 맞춰갈게요.
        </h1>
      </header>
      <ProfileForm mode="onboarding" />
    </main>
  );
}
