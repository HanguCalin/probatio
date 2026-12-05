import { describe, expect, it } from "vitest";
import { completeFeatures, FEATURE_KEYS } from "./types";

describe("completeFeatures", () => {
  it("all pursuit numbers present → complete", () => {
    expect(completeFeatures({ lag_ms: 180, overshoot: 0.1, corrections: 12, err_var: 0.3 }, FEATURE_KEYS.pursuit)).toBe(true);
  });
  it("a null, NaN, missing key or a wrong type → incomplete", () => {
    expect(completeFeatures({ lag_ms: null, overshoot: 0.1, corrections: 12, err_var: 0.3 }, FEATURE_KEYS.pursuit)).toBe(false);
    expect(completeFeatures({ lag_ms: NaN, overshoot: 0.1, corrections: 12, err_var: 0.3 }, FEATURE_KEYS.pursuit)).toBe(false);
    expect(completeFeatures({ overshoot: 0.1, corrections: 12, err_var: 0.3 }, FEATURE_KEYS.pursuit)).toBe(false);
    expect(completeFeatures({ lag_ms: true, overshoot: 0.1, corrections: 12, err_var: 0.3 }, FEATURE_KEYS.pursuit)).toBe(false);
  });
  it("hand_over_face: flags must be booleans, the rest numbers", () => {
    expect(completeFeatures({ onset_ms: 600, gesture_ok: true, overlap: 0.3, landmark_glitch: false }, FEATURE_KEYS.hand_over_face)).toBe(true);
    expect(completeFeatures({ onset_ms: 600, gesture_ok: 1, overlap: 0.3, landmark_glitch: false }, FEATURE_KEYS.hand_over_face)).toBe(false);
  });
});
