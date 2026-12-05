import { describe, expect, it } from "vitest";
import {
  colourAt,
  cssColour,
  FADE_MS,
  hslToRgb,
  isNearRed,
  maxChangesPerSecond,
  MIN_STEP_MS,
  safeSchedule,
  screenHsl,
  stepIndexAt,
  testDuration,
} from "./schedule";

describe("hslToRgb", () => {
  it("matches CSS for known colours", () => {
    expect(hslToRgb(0, 100, 50)).toEqual([255, 0, 0]);
    expect(hslToRgb(240, 100, 50)).toEqual([0, 0, 255]);
    expect(hslToRgb(120, 100, 25).map(Math.round)).toEqual([0, 128, 0]);
    expect(hslToRgb(200, 0, 50)).toEqual([127.5, 127.5, 127.5]);
  });
});

describe("screen colours", () => {
  it("desaturates hues near red and keeps one lightness", () => {
    expect(isNearRed(350)).toBe(true);
    expect(isNearRed(10)).toBe(true);
    expect(isNearRed(200)).toBe(false);
    expect(screenHsl(355).s).toBeLessThan(screenHsl(200).s);
    expect(screenHsl(-10)).toEqual(screenHsl(350));
    expect(screenHsl(5).l).toBe(screenHsl(200).l);
    expect(cssColour(200)).toBe("hsl(200 65% 58%)");
  });
});

describe("safeSchedule", () => {
  it("never shows more than 3 changes per second, even from a dense schedule", () => {
    const dense = Array.from({ length: 120 }, (_, i) => ({ t: i * 100, hue: (i * 73) % 360 }));
    const safe = safeSchedule(dense, 12_000);
    const changes = safe.slice(1).map((s) => s.t);
    expect(maxChangesPerSecond(changes)).toBeLessThanOrEqual(3);
    for (let i = 1; i < safe.length; i++) expect(safe[i].t - safe[i - 1].t).toBeGreaterThanOrEqual(MIN_STEP_MS);
  });

  it("sorts, starts at 0, drops repeats and steps past the end", () => {
    const s = safeSchedule(
      [
        { t: 2000, hue: 120 },
        { t: 50, hue: 200 },
        { t: 1000, hue: 200 },
        { t: 20_000, hue: 60 },
        { t: Number.NaN, hue: 90 },
      ],
      12_000,
    );
    expect(s).toEqual([
      { t: 0, hue: 200 },
      { t: 2000, hue: 120 },
    ]);
    expect(safeSchedule([], 12_000)).toEqual([]);
  });

  it("accepts a missing or malformed schedule from the network", () => {
    for (const bad of [undefined, null, "x", 3, {}]) {
      expect(safeSchedule(bad, 12_000)).toEqual([]);
      expect(testDuration(bad)).toBe(12_000);
    }
    const mixed = [null, 3, "a", { t: "0", hue: 1 }, { t: 0 }, { t: 0, hue: 200 }, { t: 1000, hue: 100 }];
    expect(safeSchedule(mixed, 12_000)).toEqual([
      { t: 0, hue: 200 },
      { t: 1000, hue: 100 },
    ]);
    expect(testDuration(mixed)).toBe(12_000);
  });

  it("keeps a server schedule (≥ 500 ms apart) as is", () => {
    const server = [
      { t: 0, hue: 200 },
      { t: 700, hue: 100 },
      { t: 1200, hue: 260 },
    ];
    expect(safeSchedule(server, 12_000)).toEqual(server);
  });
});

describe("colourAt / stepIndexAt", () => {
  const steps = [
    { t: 0, hue: 200 },
    { t: 1000, hue: 100 },
  ];
  it("holds the current step and cross-fades when asked", () => {
    expect(stepIndexAt(steps, 999)).toBe(0);
    expect(stepIndexAt(steps, 1000)).toBe(1);
    expect(colourAt(steps, -50)).toEqual(colourAt(steps, 0));
    expect(colourAt(steps, 1100)).toEqual(colourAt(steps, 5000));
    const a = colourAt(steps, 999);
    const b = colourAt(steps, 5000);
    const mid = colourAt(steps, 1000 + FADE_MS / 2, FADE_MS);
    for (let c = 0; c < 3; c++) expect(mid[c]).toBeCloseTo((a[c] + b[c]) / 2);
    expect(colourAt(steps, 1000 + FADE_MS, FADE_MS)).toEqual(b);
  });
});

describe("testDuration", () => {
  it("is 12 s for a server schedule, longer only to show a late last step, never over 15 s", () => {
    expect(testDuration([{ t: 0, hue: 1 }, { t: 11_000, hue: 2 }])).toBe(12_000);
    expect(testDuration([{ t: 0, hue: 1 }, { t: 12_000, hue: 2 }])).toBe(12_800);
    expect(testDuration([{ t: 0, hue: 1 }, { t: 40_000, hue: 2 }])).toBe(15_000);
  });
});

describe("maxChangesPerSecond", () => {
  it("counts changes inside any 1 s window", () => {
    expect(maxChangesPerSecond([0, 334, 668, 1002])).toBe(3);
    expect(maxChangesPerSecond([0, 300, 600, 900])).toBe(4);
    expect(maxChangesPerSecond([])).toBe(0);
  });
});
