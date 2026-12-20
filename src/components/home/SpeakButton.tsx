"use client";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { OutfitRecommendation } from "@/lib/recommend/engine";
import { speechText } from "@/lib/speech";
import type { Narrative } from "@/lib/weather/narrative";

const subscribe = () => () => {};
const useTtsSupported = () =>
  useSyncExternalStore(subscribe, () => "speechSynthesis" in window, () => false);

function koreanVoice(): SpeechSynthesisVoice | undefined {
  const voices = speechSynthesis.getVoices().filter((v) => v.lang.replace("_", "-").toLowerCase().startsWith("ko"));
  // 자연스러운 음성 우선 (Google·Yuna·네트워크 음성), 없으면 아무 한국어 음성
  return (
    voices.find((v) => /google|yuna|sora|online|natural/i.test(v.name)) ??
    voices.find((v) => !v.localService) ??
    voices[0]
  );
}

/** 브라우저 내장 음성(Web Speech API)으로 브리핑과 추천을 읽어 준다. 무료, 서버 호출 없음. */
export function SpeakButton({ narrative, rec }: { narrative: Narrative; rec: OutfitRecommendation | null }) {
  const supported = useTtsSupported();
  const [speaking, setSpeaking] = useState(false);
  const runId = useRef(0);

  useEffect(() => {
    if (!supported) return;
    speechSynthesis.getVoices(); // 일부 브라우저는 목록을 미리 불러와야 한다
    return () => speechSynthesis.cancel();
  }, [supported]);

  if (!supported) return null;

  function stop() {
    runId.current++;
    speechSynthesis.cancel();
    setSpeaking(false);
  }

  function speak() {
    stop();
    const id = runId.current;
    // 긴 문장은 일부 브라우저에서 중간에 끊겨서 문장 단위로 나눠 순서대로 읽는다
    const sentences = speechText(narrative, rec)
      .split(/(?<=[.!?])\s+/)
      .filter(Boolean);
    const voice = koreanVoice();
    sentences.forEach((text, i) => {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = "ko-KR";
      if (voice) u.voice = voice;
      u.rate = 1;
      if (i === sentences.length - 1) u.onend = () => id === runId.current && setSpeaking(false);
      u.onerror = () => id === runId.current && setSpeaking(false);
      speechSynthesis.speak(u);
    });
    setSpeaking(true);
  }

  return (
    <button
      type="button"
      onClick={speaking ? stop : speak}
      aria-pressed={speaking}
      aria-label={speaking ? "읽기 멈추기" : "오늘 날씨와 옷차림 들려주기"}
      className="flex shrink-0 items-center gap-1.5 rounded-full bg-white/20 px-3 py-2 text-sm font-semibold backdrop-blur-sm transition hover:bg-white/30 active:scale-95"
    >
      <span aria-hidden>{speaking ? "■" : "🔊"}</span>
      {speaking ? "그만" : "들려줘"}
    </button>
  );
}
