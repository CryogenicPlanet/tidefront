import * as T from "three";

const saturate = (v: number) => Math.max(0, Math.min(1, v));

// Soft shoulders merge into the neighbouring foothills. The wide side
// follows the ridge, so adjacent mountains form a continuous saddle.
export function peak(
  dx: number,
  dz: number,
  id: number,
  amplitude: number,
  lean: number,
) {
  const x = dx + lean * 0.38,
    z = dz + lean * 0.28;
  const u = x + lean * z,
    v = z - lean * x;
  const r = Math.sin(5 * u + id);
  const valley = v + 0.095 * r;
  const dome = saturate(1 - 0.215 * u * u - 0.35 * valley * valley);
  const rib = Math.sin(8 * u + 3 * v + id);
  return amplitude * dome * dome * (0.95 + 0.045 * r + 0.025 * rib);
}

const scree = new T.Color("#526474");
const ink = new T.Color("#202a43");
const slate = new T.Color("#527f9a");
const ice = new T.Color("#a9cadd");
const ivory = new T.Color("#fff4e3");
const sunset = new T.Color("#ffac86");

export function rockColor(
  color: T.Color,
  tx: number,
  tz: number,
  y: number,
  rocks: number,
  fine: number,
  grit: number,
): void {
  // Long ribbons of snow collect on ledges well below the exposed summits.
  // World coordinates keep the streaks continuous across patch boundaries.
  const grain = tx + 0.46 * tz + fine * 0.13;
  const fold = Math.sin(grain * 9 + tz * 1.7);
  const ledge = Math.sin(grain * 18 - tz * 2.6 + y * 1.4);
  const light = 0.29 * fold + 0.16 * ledge + (fine - 0.5) * 0.75;
  const drift = y + light + (grit - 0.5) * 0.12;
  color.lerp(scree, saturate((rocks - 0.12) * 1.75));
  color.lerp(ink, saturate((rocks - 0.36) * 1.65));
  color.lerp(
    slate,
    saturate(0.42 + 2 * light) * saturate((rocks - 0.25) * 1.5),
  );
  color.lerp(ice, saturate((drift - 1.04) * 3.1));
  color.lerp(ivory, saturate((drift - 1.35) * 4.6));
  color.lerp(sunset, saturate((ledge - 0.77) * 4) * saturate((y - 1.31) * 2));
}
