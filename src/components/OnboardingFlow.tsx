"use client";
import { useState } from "react";
import { ProfileForm } from "./ProfileForm";

const POINTS = [
  { icon: "🌡️", text: "어제 같은 시각보다 몇 도 춥고 더운지" },
  { icon: "👕", text: "아침 외출 시각에 맞는 옷 한 벌" },
  { icon: "🤝", text: "\u201c추웠어 / 딱 맞았어\u201d 한 탭이면 2주쯤 뒤 내 체질에 맞춰져요" },
];

export function OnboardingFlow() {
  const [step, setStep] = useState<"intro" | "form">("intro");

  const start = () => {
    setStep("form");
    window.scrollTo(0, 0);
  };

  if (step === "intro") {
    return (
      <main className="flex min-h-[calc(100dvh-3rem)] flex-col">
        <div className="flex justify-end pt-2">
          <button type="button" onClick={start} className="text-sm font-semibold text-blue-600 dark:text-blue-400">
            바로 설정하기 →
          </button>
        </div>
        <header className="mt-4">
          <div className="grid size-14 place-items-center rounded-2xl bg-gradient-to-b from-blue-400 to-blue-600 text-3xl shadow-lg shadow-blue-500/30">
            ⛅
          </div>
          <h1 className="mt-5 text-2xl font-bold leading-snug">반가워요, 뭐입지예요 👋</h1>
        </header>

        <section className="mt-6 rounded-3xl bg-white p-5 shadow-sm dark:bg-slate-900">
          <p className="font-semibold">매일 아침 이것만 알려 드려요</p>
          <ul className="mt-3 space-y-2.5">
            {POINTS.map((p) => (
              <li key={p.icon} className="flex gap-2.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300 [word-break:keep-all]">
                <span aria-hidden>{p.icon}</span>
                {p.text}
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-slate-400">사진도, 옷장 등록도 필요 없어요.</p>
        </section>

        <div className="mt-auto pt-6 pb-2">
          <button
            type="button"
            onClick={start}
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
