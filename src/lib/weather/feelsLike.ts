/**
 * 기상청 체감온도 산출식.
 * - 겨울철(기온 10°C 이하, 풍속 1.3m/s 이상): 풍속 기반 Wind Chill
 * - 여름철(기온 25°C 이상, 습도 있음): 습구온도(Stull) 기반 체감온도
 * - 그 외: 기온 그대로
 */
export function feelsLike(tempC: number, windMs: number, humidity: number | null): number {
  if (tempC <= 10 && windMs >= 1.3) {
    const v = Math.pow(windMs * 3.6, 0.16); // km/h
    return 13.12 + 0.6215 * tempC - 11.37 * v + 0.3965 * v * tempC;
  }
  if (tempC >= 25 && humidity != null) {
    const rh = humidity;
    const tw =
      tempC * Math.atan(0.151977 * Math.sqrt(rh + 8.313659)) +
      Math.atan(tempC + rh) -
      Math.atan(rh - 1.67633) +
      0.00391838 * Math.pow(rh, 1.5) * Math.atan(0.023101 * rh) -
      4.686035;
    return -0.2442 + 0.55399 * tw + 0.45535 * tempC - 0.0022 * tw * tw + 0.00278 * tw * tempC + 3.0;
  }
  return tempC;
}

export const round1 = (n: number) => Math.round(n * 10) / 10;
