import { describe, expect, it } from "vitest";
import {
  axisSignFromGravity,
  colorFeatures,
  lightMoveFeatures,
  pearson,
  sizeMotionCorr,
  type FaceSample,
  type MotionSample,
} from "./features";
import { colourAt, FADE_MS, safeSchedule, testDuration, type HueStep } from "./schedule";

// Deterministic PRNG + Gaussian noise so every run sees the same synthetic data.
function rng(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const gauss = () => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next());
  return { next, gauss };
}

/** Like server/plans.py colour_schedule: steps 500–1500 ms apart, hue jumps ≥ 60°, never red. */
function serverSchedule(seed: number, duration = 12_000): HueStep[] {
  const r = rng(seed);
  const out: HueStep[] = [];
  let t = 0;
  let hue = 30 + Math.floor(r.next() * 300);
  while (t < duration) {
    out.push({ t, hue });
    t += 500 + Math.floor(r.next() * 1000);
    let h = hue;
    while (Math.min(Math.abs(h - hue), 360 - Math.abs(h - hue)) < 60) h = 30 + Math.floor(r.next() * 300);
    hue = h;
  }
  return out;
}

const ALBEDO = [0.75, 0.55, 0.45]; // skin reflects red most

/** Camera frames at ~30 fps (jittered) of a face lit by ambient light + the screen colour `delay` ms ago. */
function litFace(
  steps: HueStep[],
  opts: { delay: number; seed: number; fadeMs?: number; screen?: number; noise?: number; boxW?: (t: number) => number },
): FaceSample[] {
  const { delay, seed, fadeMs = 0, screen = 0.6, noise = 1, boxW = () => 0.32 } = opts;
  const r = rng(seed);
  const out: FaceSample[] = [];
  for (let t = 0; t < 12_000; t += 28 + r.next() * 12) {
    const s = colourAt(steps, t - delay, fadeMs);
    // Overall brightness also changes as the phone moves (chromaticity must ignore this).
    const bright = 1 + 0.25 * Math.sin((2 * Math.PI * t) / 3000);
    const rgb = [0, 1, 2].map((c) => ALBEDO[c] * bright * (90 + screen * s[c]) + noise * r.gauss()) as [
      number,
      number,
      number,
    ];
    out.push({ t, box_w: boxW(t), skin_rgb: rgb });
  }
  return out;
}

describe("colorFeatures", () => {
  const steps = safeSchedule(serverSchedule(7), 12_000);

  it("finds a 150 ms delay with a high correlation", () => {
    const f = colorFeatures(litFace(steps, { delay: 150, seed: 1 }), steps);
    expect(f).not.toBeNull();
    expect(f!.color_lag_ms).toBeGreaterThanOrEqual(130);
    expect(f!.color_lag_ms).toBeLessThanOrEqual(170);
    expect(f!.color_corr).toBeGreaterThan(0.8);
  });

  it("finds a 400 ms delay too (the lag is measured, not assumed)", () => {
    const f = colorFeatures(litFace(steps, { delay: 400, seed: 2 }), steps);
    expect(Math.abs(f!.color_lag_ms - 400)).toBeLessThanOrEqual(20);
    expect(f!.color_corr).toBeGreaterThan(0.8);
  });

  it("follows the reduced-motion cross-fade", () => {
    const face = litFace(steps, { delay: 150, seed: 3, fadeMs: FADE_MS });
    const f = colorFeatures(face, steps, { fadeMs: FADE_MS });
    expect(Math.abs(f!.color_lag_ms - 150)).toBeLessThanOrEqual(20);
    expect(f!.color_corr).toBeGreaterThan(0.8);
  });

  it("gives a low correlation when the skin colour does not change", () => {
    const f = colorFeatures(litFace(steps, { delay: 150, seed: 4, screen: 0 }), steps);
    expect(f).not.toBeNull();
    expect(f!.color_corr).toBeLessThan(0.3);
  });

  it("gives exactly 0 for a perfectly constant skin colour", () => {
    const face = Array.from({ length: 300 }, (_, i) => ({ t: i * 40, box_w: 0.3, skin_rgb: [180, 140, 120] as [number, number, number] }));
    expect(colorFeatures(face, steps)!.color_corr).toBe(0);
  });

  it("gives a low correlation for a video lit by a different schedule (replay)", () => {
    for (const seed of [11, 12, 13]) {
      const other = safeSchedule(serverSchedule(seed * 31), 12_000);
      const f = colorFeatures(litFace(other, { delay: 150, seed }), steps);
      expect(f!.color_corr).toBeLessThan(0.5);
    }
  });

  it("is null with too little face data or a schedule with no change", () => {
    const face = litFace(steps, { delay: 150, seed: 5 });
    expect(colorFeatures(face.slice(0, 50), steps)).toBeNull(); // ~1.5 s
    expect(colorFeatures([], steps)).toBeNull();
    expect(colorFeatures(face, [{ t: 0, hue: 200 }])).toBeNull();
  });
});

/** Phone moving toward (+) and away from the face along the screen normal, in metres. */
const pos = (t: number) => 0.08 * Math.sin((2 * Math.PI * t) / 3500);
const posAcc = (t: number) => -0.08 * ((2 * Math.PI) / 3.5) ** 2 * Math.sin((2 * Math.PI * t) / 3500);

function phone(seed: number, opts: { acc?: (t: number) => number; sign?: 1 | -1; gravityZ?: number } = {}): MotionSample[] {
  const { acc = posAcc, sign = 1, gravityZ = 0 } = opts;
  const r = rng(seed);
  const out: MotionSample[] = [];
  for (let t = 0; t < 12_000; t += 16 + r.next() * 2) {
    out.push({ t, ax: 0.05 * r.gauss(), ay: 0.05 * r.gauss(), az: sign * (acc(t) + gravityZ + 0.05 * r.gauss()) });
  }
  return out;
}

/** Face width / frame width at distance 0.35 m − pos, seen by the camera `delay` ms late. */
const boxFrom = (p: (t: number) => number, delay = 100) => (t: number) => 0.12 / (0.35 - p(t - delay));

function faceBox(seed: number, boxW: (t: number) => number): FaceSample[] {
  const r = rng(seed);
  const out: FaceSample[] = [];
  for (let t = 0; t < 12_000; t += 28 + r.next() * 12) {
    out.push({ t, box_w: boxW(t) + 0.002 * r.gauss(), skin_rgb: [180, 140, 120] });
  }
  return out;
}

describe("sizeMotionCorr", () => {
  it("is high when the face grows as the phone moves toward it", () => {
    const c = sizeMotionCorr(faceBox(1, boxFrom(pos)), phone(2));
    expect(c).toBeGreaterThan(0.7);
  });

  it("ignores a constant gravity component on z", () => {
    const c = sizeMotionCorr(faceBox(3, boxFrom(pos)), phone(4, { gravityZ: 4.2 }));
    expect(c).toBeGreaterThan(0.7);
  });

  it("handles browsers with inverted axes through axisSign", () => {
    const face = faceBox(5, boxFrom(pos));
    const inverted = phone(6, { sign: -1 });
    expect(sizeMotionCorr(face, inverted, { axisSign: -1 })).toBeGreaterThan(0.7);
    expect(sizeMotionCorr(face, inverted, { axisSign: 1 })).toBeLessThan(-0.5);
  });

  it("is low when the face size changes but the phone does not move (looped video)", () => {
    for (const seed of [7, 8, 9]) {
      const c = sizeMotionCorr(faceBox(seed, boxFrom(pos)), phone(seed + 100, { acc: () => 0 }));
      expect(c).not.toBeNull();
      expect(c!).toBeLessThan(0.5);
    }
  });

  it("is low when the phone moves on a rhythm the face does not follow", () => {
    const other = (t: number) => -0.06 * ((2 * Math.PI) / 2.3) ** 2 * Math.sin((2 * Math.PI * t) / 2300 + 1);
    const c = sizeMotionCorr(faceBox(10, boxFrom(pos)), phone(11, { acc: other }));
    expect(c!).toBeLessThan(0.5);
  });

  it("is negative when the face shrinks as the phone moves toward it", () => {
    const c = sizeMotionCorr(faceBox(12, boxFrom((t) => -pos(t))), phone(13));
    expect(c!).toBeLessThan(-0.5);
  });

  it("is 0 when neither side moves, null with too little overlap", () => {
    const still = faceBox(14, () => 0.3).map((f) => ({ ...f, box_w: 0.3 }));
    const quiet = phone(15, { acc: () => 0 }).map((m) => ({ ...m, az: 0 }));
    expect(sizeMotionCorr(still, quiet)).toBe(0);
    expect(sizeMotionCorr(faceBox(16, boxFrom(pos)).slice(0, 60), phone(17))).toBeNull();
    expect(sizeMotionCorr(faceBox(16, boxFrom(pos)), [])).toBeNull();
  });
});

describe("axisSignFromGravity", () => {
  it("reads the axis convention from gravity while the phone is held up", () => {
    expect(axisSignFromGravity([{ gy: 8.5, gz: 4.9 }, { gy: 9, gz: 3 }])).toBe(1); // W3C (Android)
    expect(axisSignFromGravity([{ gy: -8.5, gz: -4.9 }])).toBe(-1); // inverted (older iOS)
    // Phone held flat: ambiguous (lying down, screen down, W3C axes), so W3C is assumed.
    expect(axisSignFromGravity([{ gy: 0.5, gz: -9.7 }])).toBe(1);
    expect(axisSignFromGravity([{ gy: -1, gz: -9.7 }])).toBe(1);
    expect(axisSignFromGravity([])).toBe(1);
  });
});

describe("lightMoveFeatures", () => {
  it("returns all three contract features for a live face + moving phone", () => {
    const steps = safeSchedule(serverSchedule(21), testDuration(serverSchedule(21)));
    const face = litFace(steps, { delay: 150, seed: 22, boxW: boxFrom(pos) });
    const f = lightMoveFeatures(face, phone(23), steps);
    expect(f).not.toBeNull();
    expect(Object.keys(f!).sort()).toEqual(["color_corr", "color_lag_ms", "size_motion_corr"]);
    expect(f!.color_corr).toBeGreaterThan(0.8);
    expect(f!.size_motion_corr).toBeGreaterThan(0.7);
  });

  it("is null when any feature can't be computed", () => {
    const steps = safeSchedule(serverSchedule(24), 12_000);
    const face = litFace(steps, { delay: 150, seed: 25 });
    expect(lightMoveFeatures(face, [], steps)).toBeNull();
    expect(lightMoveFeatures([], phone(26), steps)).toBeNull();
  });
});

describe("pearson", () => {
  it("is 1, −1 and 0 for known inputs", () => {
    expect(pearson([1, 2, 3, 4], [2, 4, 6, 8])).toBeCloseTo(1);
    expect(pearson([1, 2, 3, 4], [8, 6, 4, 2])).toBeCloseTo(-1);
    expect(pearson([1, 2, 3, 4], [5, 5, 5, 5])).toBe(0);
  });
});
