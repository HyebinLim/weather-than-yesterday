/**
 * 주요 ASOS(종관기상관측) 지점. 어제 날씨 캐시가 없을 때
 * 가장 가까운 지점의 '어제 관측값'을 가져오는 데 사용한다.
 */
export const ASOS_STATIONS: { id: number; name: string; lat: number; lon: number }[] = [
  { id: 90, name: "속초", lat: 38.2509, lon: 128.5647 },
  { id: 98, name: "동두천", lat: 37.9019, lon: 127.0607 },
  { id: 99, name: "파주", lat: 37.8859, lon: 126.7665 },
  { id: 100, name: "대관령", lat: 37.6771, lon: 128.7183 },
  { id: 101, name: "춘천", lat: 37.9026, lon: 127.7357 },
  { id: 105, name: "강릉", lat: 37.7515, lon: 128.891 },
  { id: 108, name: "서울", lat: 37.5714, lon: 126.9658 },
  { id: 112, name: "인천", lat: 37.4776, lon: 126.6244 },
  { id: 114, name: "원주", lat: 37.3375, lon: 127.9466 },
  { id: 119, name: "수원", lat: 37.2723, lon: 126.9853 },
  { id: 127, name: "충주", lat: 36.9705, lon: 127.9525 },
  { id: 129, name: "서산", lat: 36.7766, lon: 126.4939 },
  { id: 130, name: "울진", lat: 36.9918, lon: 129.4128 },
  { id: 131, name: "청주", lat: 36.6392, lon: 127.4407 },
  { id: 133, name: "대전", lat: 36.372, lon: 127.3721 },
  { id: 135, name: "추풍령", lat: 36.2202, lon: 127.9946 },
  { id: 136, name: "안동", lat: 36.5729, lon: 128.7073 },
  { id: 138, name: "포항", lat: 36.0326, lon: 129.3796 },
  { id: 140, name: "군산", lat: 36.0053, lon: 126.7614 },
  { id: 143, name: "대구", lat: 35.878, lon: 128.653 },
  { id: 146, name: "전주", lat: 35.8408, lon: 127.1172 },
  { id: 152, name: "울산", lat: 35.5824, lon: 129.3347 },
  { id: 155, name: "창원", lat: 35.1702, lon: 128.5728 },
  { id: 156, name: "광주", lat: 35.1729, lon: 126.8916 },
  { id: 159, name: "부산", lat: 35.1047, lon: 129.032 },
  { id: 162, name: "통영", lat: 34.8455, lon: 128.4356 },
  { id: 165, name: "목포", lat: 34.8169, lon: 126.3812 },
  { id: 168, name: "여수", lat: 34.7393, lon: 127.7406 },
  { id: 184, name: "제주", lat: 33.5141, lon: 126.5297 },
  { id: 189, name: "서귀포", lat: 33.2462, lon: 126.5653 },
  { id: 192, name: "진주", lat: 35.1638, lon: 128.04 },
  { id: 201, name: "강화", lat: 37.7074, lon: 126.4463 },
  { id: 202, name: "양평", lat: 37.4886, lon: 127.4945 },
  { id: 203, name: "이천", lat: 37.264, lon: 127.4842 },
  { id: 232, name: "천안", lat: 36.7624, lon: 127.2927 },
];

export function nearestStation(lat: number, lon: number) {
  let best = ASOS_STATIONS[0];
  let bestD = Infinity;
  const cosLat = Math.cos((lat * Math.PI) / 180);
  for (const s of ASOS_STATIONS) {
    const d = (s.lat - lat) ** 2 + ((s.lon - lon) * cosLat) ** 2;
    if (d < bestD) {
      bestD = d;
      best = s;
    }
  }
  return best;
}
