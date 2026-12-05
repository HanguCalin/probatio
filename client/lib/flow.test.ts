import { describe, expect, it } from "vitest";
import { hasAsked, isBlocked, nextOpen, outcomeOf, type FlowState } from "./flow";

// Gate 0 is the access gate; the rest mirror the device plans in contracts §1.
const LAPTOP: FlowState["needs"] = [undefined, undefined, ["camera"], undefined]; // pursuit, hand_over_face, mirror_hand
const PHONE: FlowState["needs"] = [undefined, undefined, ["camera", "motion"]]; // pursuit, light_move

const state = (over: Partial<FlowState>): FlowState => ({
  needs: LAPTOP,
  step: 0,
  camera: "idle",
  motion: "idle",
  outcomes: {},
  ...over,
});

describe("hasAsked", () => {
  it("is false while idle or waiting for the browser", () => {
    expect(hasAsked({ camera: "idle" })).toBe(false);
    expect(hasAsked({ camera: "asking" })).toBe(false);
  });
  it("is true once the camera answer is in", () => {
    for (const camera of ["granted", "denied", "unavailable"] as const) expect(hasAsked({ camera })).toBe(true);
  });
});

describe("before access is answered", () => {
  it("blocks nothing and decides nothing, even while asking", () => {
    for (const camera of ["idle", "asking"] as const) {
      const s = state({ camera, motion: camera });
      expect([0, 1, 2, 3].map((i) => isBlocked(s, i))).toEqual([false, false, false, false]);
      expect([0, 1, 2, 3].map((i) => outcomeOf(s, i))).toEqual([undefined, undefined, undefined, undefined]);
      expect(nextOpen(s, 0)).toBe(1);
    }
  });
});

describe("laptop", () => {
  it("camera granted: the access gate shows cleared and every test stays open", () => {
    const s = state({ camera: "granted", motion: "unavailable" });
    expect(outcomeOf(s, 0)).toBe("cleared");
    expect(isBlocked(s, 2)).toBe(false);
    expect(nextOpen(s, 1)).toBe(2);
  });

  it("camera denied: hand over face is skipped and the flow jumps past it", () => {
    const s = state({ camera: "denied", motion: "unavailable" });
    expect(outcomeOf(s, 0)).toBeUndefined(); // the access gate is decided by the user's button, not here
    expect(outcomeOf(s, 2)).toBe("skipped");
    expect(nextOpen(s, 0)).toBe(1);
    expect(nextOpen(s, 1)).toBe(3);
  });

  it("the last open test leads to the result screen", () => {
    const s = state({ camera: "denied", motion: "unavailable", step: 3 });
    expect(nextOpen(s, 3)).toBe(LAPTOP.length);
  });
});

describe("phone", () => {
  it("motion denied with camera granted: light & move is skipped, pursuit is not", () => {
    const s = state({ needs: PHONE, camera: "granted", motion: "denied" });
    expect(isBlocked(s, 1)).toBe(false);
    expect(outcomeOf(s, 2)).toBe("skipped");
    expect(nextOpen(s, 1)).toBe(PHONE.length);
  });

  it("camera unavailable blocks light & move even when motion is granted", () => {
    const s = state({ needs: PHONE, camera: "unavailable", motion: "granted" });
    expect(isBlocked(s, 2)).toBe(true);
  });

  it("when every remaining test is blocked, the access gate leads straight to the result", () => {
    const s = state({ needs: [undefined, ["camera"], ["camera", "motion"]], camera: "denied", motion: "denied" });
    expect(nextOpen(s, 0)).toBe(3);
  });
});

describe("recorded outcomes", () => {
  it("win over derived ones", () => {
    const s = state({ camera: "granted", step: 1, outcomes: { 0: "cleared", 1: "skipped" } });
    expect(outcomeOf(s, 1)).toBe("skipped");
  });

  it("the access gate is only auto-cleared while it is the current gate", () => {
    const s = state({ camera: "granted", step: 1 });
    expect(outcomeOf(s, 0)).toBeUndefined();
  });

  it("the access gate itself is never blocked", () => {
    const s = state({ needs: [["camera"], undefined], camera: "denied" });
    expect(isBlocked(s, 0)).toBe(false);
  });
});
