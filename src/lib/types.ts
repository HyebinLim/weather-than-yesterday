export type ColdSensitivity = "cold" | "normal" | "hot";
export type Style = "office" | "casual" | "sporty";
export type OuterId = string; // 카탈로그(DB)의 outer id
/** 옷마다 학습: n 입은 횟수, shift 따뜻함 보정, skip "오늘은 다른 걸로" 건너뛴 횟수 */
/** 옷마다 학습: n 입은 횟수, shift 따뜻함 보정, skip 바꾼 횟수, pt '바꾸기'로 고른 날의 기준 체감(최근 6번) */
export type ItemStats = Record<string, { n: number; shift: number; skip?: number; pt?: number[] }>;
/** 피드백 세부 태그로 배운 것 (0~3): 손발·목이 시린 편 / 실내에서 더운 편 */
export type Comfort = { extremities?: number; indoor_hot?: number };
export type Feedback = "ok" | "cold" | "hot";
/** 한 번 나갈 때 바깥에 있는 시간 */
export type OutdoorTime = "10m" | "30m" | "1h" | "3h";

export interface UserProfile {
  id: string;
  cold_sensitivity: ColdSensitivity;
  styles: Style[];
  owned_outers: OuterId[];
  morning_window: string; // "HH:MM-HH:MM"
  evening_window: string;
  temp_offset: number;
  excluded_items: string[];
  outdoor_time: OutdoorTime;
  /** 원피스·치마도 추천받기 */
  skirt_ok: boolean;
  /** 입은 옷으로 학습: { 옷 id: { n: 입은 횟수, shift: 따뜻함 보정 °C } } */
  item_stats: ItemStats;
  comfort?: Comfort | null;
  lat: number | null;
  lon: number | null;
  onboarded_at: string | null;
}

/** 한 시각(HH:00)의 날씨. 단기예보 카테고리 이름을 소문자로 사용. */
export interface HourWeather {
  tmp: number; // 기온 °C
  wsd: number; // 풍속 m/s
  pty: number; // 강수형태 0없음 1비 2비/눈 3눈 4소나기
  pop: number; // 강수확률 %
  pcp: number; // 1시간 강수량 mm
  sno: number; // 1시간 신적설 cm
  reh: number | null; // 습도 %
  sky: number | null; // 하늘상태 1맑음 3구름많음 4흐림
}

/** key = "00".."23" */
export type HourlyWeather = Record<string, HourWeather>;

export const SENSITIVITY_OFFSET: Record<ColdSensitivity, number> = {
  cold: -2,
  normal: 0,
  hot: 2,
};
