/**
 * Light & Move colour schedule: what the screen shows, and when (pure functions, no DOM).
 *
 * The server sends `schedule: [{ t, hue }]` (t in ms from test start, contracts §1). Before showing it
 * the client enforces the photosensitivity rules itself, whatever the server or a dev mock sent
 * (AGENTS.md §8): at most 3 colour changes per second (a step closer than MIN_STEP_MS to the last
 * kept one is dropped), no saturated red (saturation is lowered for hues near red), constant lightness
 * (no strobing), and steps that repeat the current hue are dropped (not a change).
 */

export type HueStep = { t: number; hue: number };
export type Rgb = [number, number, number];

/** 3 changes per second at most: consecutive changes are at least 334 ms apart. */
export const MIN_STEP_MS = 334;
/** Reduced motion: the screen cross-fades between colours over this long instead of cutting. */
export const FADE_MS = 300;

const SATURATION = 65;
const RED_SATURATION = 30;
const LIGHTNESS = 58;

/** Hues in [340, 360) ∪ [0, 20] are near red: shown desaturated. */
export function isNearRed(hue: number): boolean {
  const h = ((hue % 360) + 360) % 360;
  return h >= 340 || h <= 20;
}

/** The HSL colour shown for a hue (CSS units: saturation and lightness in %). */
export function screenHsl(hue: number): { h: number; s: number; l: number } {
  const h = ((Math.round(hue) % 360) + 360) % 360;
  return { h, s: isNearRed(h) ? RED_SATURATION : SATURATION, l: LIGHTNESS };
}

export function cssColour(hue: number): string {
  const { h, s, l } = screenHsl(hue);
  return `hsl(${h} ${s}% ${l}%)`;
}

/** CSS hsl() → sRGB, 0–255 (the CSS Color 4 algorithm). */
export function hslToRgb(h: number, s: number, l: number): Rgb {
  const sat = s / 100;
  const light = l / 100;
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    const a = sat * Math.min(light, 1 - light);
    return 255 * (light - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)));
  };
  return [f(0), f(8), f(4)];
}

export function screenRgb(hue: number): Rgb {
  const { h, s, l } = screenHsl(hue);
  return hslToRgb(h, s, l);
}

/** Test length: the server's 12 s, stretched to show the last step for 0.8 s, never over 15 s. */
export function testDuration(schedule: readonly HueStep[]): number {
  const last = schedule.reduce((m, s) => (Number.isFinite(s.t) ? Math.max(m, s.t) : m), 0);
  return Math.min(15_000, Math.max(12_000, last + 800));
}

/**
 * The steps actually shown: sorted, inside [0, durationMs), first step moved to t = 0,
 * no two changes closer than MIN_STEP_MS, no step that repeats the shown colour.
 */
export function safeSchedule(schedule: readonly HueStep[], durationMs: number): HueStep[] {
  const sorted = schedule
    .filter((s) => Number.isFinite(s.t) && Number.isFinite(s.hue) && s.t < durationMs)
    .map((s) => ({ t: Math.max(0, s.t), hue: screenHsl(s.hue).h }))
    .sort((a, b) => a.t - b.t);
  const out: HueStep[] = [];
  for (const s of sorted) {
    const last = out[out.length - 1];
    if (!last) {
      out.push({ t: 0, hue: s.hue });
      continue;
    }
    if (s.hue === last.hue) continue;
    if (s.t - last.t < MIN_STEP_MS) continue;
    out.push(s);
  }
  return out;
}

/** Index of the step shown at time t (−1 before the first step, i.e. never for a safe schedule). */
export function stepIndexAt(steps: readonly HueStep[], t: number): number {
  let i = -1;
  for (let k = 0; k < steps.length && steps[k].t <= t; k++) i = k;
  return i;
}

/**
 * Screen colour (sRGB 0–255) at time t. With `fadeMs` > 0 it follows the reduced-motion cross-fade
 * (CSS interpolates legacy colours linearly in sRGB). Before the first step: the first colour.
 */
export function colourAt(steps: readonly HueStep[], t: number, fadeMs = 0): Rgb {
  if (steps.length === 0) return [0, 0, 0];
  const i = Math.max(0, stepIndexAt(steps, t));
  const cur = screenRgb(steps[i].hue);
  if (fadeMs <= 0 || i === 0) return cur;
  const p = (t - steps[i].t) / fadeMs;
  if (p >= 1) return cur;
  const prev = screenRgb(steps[i - 1].hue);
  return [0, 1, 2].map((c) => prev[c] + (cur[c] - prev[c]) * p) as Rgb;
}

/** Largest number of colour changes inside any 1-second window (used by the tests). */
export function maxChangesPerSecond(changeTimes: readonly number[]): number {
  const ts = [...changeTimes].sort((a, b) => a - b);
  let best = 0;
  for (let i = 0, j = 0; i < ts.length; i++) {
    while (ts[i] - ts[j] >= 1000) j++;
    best = Math.max(best, i - j + 1);
  }
  return best;
}
