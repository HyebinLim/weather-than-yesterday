/**
 * 음성 안내용 문장 만들기 (순수 함수). 화면 문장을 TTS가 자연스럽게 읽도록 다듬는다.
 *  "-6°C" → "영하 6도", "-5~1°" → "영하 5도에서 1도", 이모지 제거
 */
import type { OutfitRecommendation } from "@/lib/recommend/engine";
import type { Narrative } from "@/lib/weather/narrative";

const EMOJI = /[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu;

export function normalizeForSpeech(text: string): string {
  return text
    .replace(EMOJI, "")
    .replace(/(-?\d+)°C?\s*에서\s*(-?\d+)°C?/g, "$1도에서 $2도")
    .replace(/(-?\d+)~(-?\d+)°C?/g, "$1도에서 $2도")
    .replace(/(-?\d+)\s*°C?/g, "$1도")
    .replace(/(^|[^\d])-(\d+)도/g, "$1영하 $2도")
    .replace(/(\d+(?:\.\d+)?)m\/s/g, "초속 $1미터")
    .replace(/(\d+)%/g, "$1퍼센트")
    .replace(/\s*→\s*/g, ", ")
    .replace(/[·•]/g, ",")
    .replace(/\s+([.,!?])/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

export function speechText(n: Narrative, rec: OutfitRecommendation | null): string {
  // 헤드라인 끝엔 마침표가 없어서, 붙여 읽지 않도록 문장으로 끊어 준다
  const parts = [`${(n.conclusion ?? n.headline).trim()}.`, n.keyLine, n.body];
  if (rec) {
    const wear = [rec.outer, rec.top, rec.bottom, rec.legwear, rec.shoes].filter(Boolean).map((i) => i!.name.replace(/·/g, " "));
    if (wear.length) parts.push(`오늘은 ${wear.join(", ")} 차림을 추천해요.`);
    if (rec.extras.length) parts.push(`${rec.extras.map((e) => e.name.replace(/·/g, " ")).join(", ")} 챙기세요.`);
  }
  return normalizeForSpeech(parts.join(" "));
}
