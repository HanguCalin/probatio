// Radar geometry: pure functions, no DOM. Family scores live in [−2, +2] (contracts §1).
import { FAMILIES, type Family } from "@/lib/api/types";

export const SCORE_MIN = -2;
export const SCORE_MAX = 2;

/** Share of the outer radius kept free in the middle (room for the humanness %): the −2 ring sits here. */
export const INNER_SHARE = 0.25;

/** Axis names in plain words, in FAMILIES order. */
export const FAMILY_LABELS: Record<Family, string> = {
  motor: "Movement",
  physical: "Physical",
  behaviour: "Behaviour",
  env: "Device",
  trap: "Traps",
};

/** Clamp to [−2, +2]; anything that isn't a finite number counts as 0 (no evidence). */
export function clampScore(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.min(SCORE_MAX, Math.max(SCORE_MIN, v));
}

/**
 * Score → distance from the centre. −2 lands on the inner ring (`rMax * INNER_SHARE`), +2 on the
 * outer ring, linearly between, so 0 sits exactly halfway between them and negatives fall inside it.
 */
export function scoreToRadius(v: number, rMax: number): number {
  const rMin = rMax * INNER_SHARE;
  return rMin + ((clampScore(v) - SCORE_MIN) / (SCORE_MAX - SCORE_MIN)) * (rMax - rMin);
}

/** Angle of axis i of n: the first axis points straight up, the rest follow clockwise. */
export function axisAngle(i: number, n: number): number {
  return -Math.PI / 2 + (2 * Math.PI * i) / n;
}

export function polar(cx: number, cy: number, r: number, angle: number): [number, number] {
  return [cx + r * Math.cos(angle), cy + r * Math.sin(angle)];
}

const round2 = (v: number) => Math.round(v * 100) / 100;

/** SVG `points` for one value per axis (also used for the reference rings with a constant score). */
export function radarPoints(values: readonly number[], cx: number, cy: number, rMax: number): string {
  return values
    .map((v, i) => polar(cx, cy, scoreToRadius(v, rMax), axisAngle(i, values.length)).map(round2).join(","))
    .join(" ");
}

/** The five family values in axis order; a missing family counts as 0. */
export function familyValues(families: Partial<Record<Family, number>>): number[] {
  return FAMILIES.map((f) => clampScore(families[f] ?? 0));
}

/** "+1.6", "−1.4" (real minus sign), "0". Clamped, one decimal. */
export function formatScore(v: number): string {
  const r = Math.round(clampScore(v) * 10) / 10;
  if (r === 0) return "0";
  return `${r > 0 ? "+" : "−"}${Math.abs(r).toFixed(1)}`;
}

/** Screen-reader text: "Movement +1.6, Physical +1.1, …". */
export function describeFamilies(families: Partial<Record<Family, number>>): string {
  return FAMILIES.map((f) => `${FAMILY_LABELS[f]} ${formatScore(families[f] ?? 0)}`).join(", ");
}
