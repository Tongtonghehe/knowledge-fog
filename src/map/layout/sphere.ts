import type { LngLat } from "../../types.ts";

const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;

// 从 [lon, lat] 出发，沿方位角 bearingDeg 走 distDeg 度
export function dest([lon, lat]: LngLat, bearingDeg: number, distDeg: number): LngLat {
  const φ1 = rad(lat),
    λ1 = rad(lon),
    θ = rad(bearingDeg),
    δ = rad(distDeg);
  const φ2 = Math.asin(Math.sin(φ1) * Math.cos(δ) + Math.cos(φ1) * Math.sin(δ) * Math.cos(θ));
  const λ2 =
    λ1 + Math.atan2(Math.sin(θ) * Math.sin(δ) * Math.cos(φ1), Math.cos(δ) - Math.sin(φ1) * Math.sin(φ2));
  return [((deg(λ2) + 540) % 360) - 180, deg(φ2)];
}

// 两点之间的球面距离（度）
export function gd(a: LngLat, b: LngLat): number {
  const [λ1, φ1] = a.map(rad),
    [λ2, φ2] = b.map(rad);
  return deg(
    Math.acos(
      Math.max(
        -1,
        Math.min(1, Math.sin(φ1) * Math.sin(φ2) + Math.cos(φ1) * Math.cos(φ2) * Math.cos(λ2 - λ1)),
      ),
    ),
  );
}

// 从 a 看 b 的初始方位角（度，0 为正北，顺时针）
export function bearing(a: LngLat, b: LngLat): number {
  const [λ1, φ1] = a.map(rad),
    [λ2, φ2] = b.map(rad);
  const y = Math.sin(λ2 - λ1) * Math.cos(φ2);
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(λ2 - λ1);
  return (deg(Math.atan2(y, x)) + 360) % 360;
}
