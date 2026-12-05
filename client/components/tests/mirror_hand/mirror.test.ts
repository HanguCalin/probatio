import { describe, expect, it } from "vitest";
import { extractMirrorHandFeatures } from "@/lib/features/mirrorHand.js";
import { humanMirror, makeMirrorPath, makeRng } from "@/lib/features/synthetic.js";
import {
  PATH_SIZE,
  TOTAL_MS,
  angleAt,
  clampToArea,
  makeLoop,
  phaseSchedule,
  rotate,
  stepCursor,
  validAngle,
  type CursorSample,
  type Phase,
  type Point,
} from "./mirror";

const close = (p: Point, x: number, y: number) => {
  expect(p.x).toBeCloseTo(x, 9);
  expect(p.y).toBeCloseTo(y, 9);
};

describe("rotate", () => {
  it("uses [cos −sin; sin cos] in screen coordinates: 90° turns right into down", () => {
    close(rotate(1, 0, 90), 0, 1);
    close(rotate(0, 1, 90), -1, 0);
    close(rotate(1, 0, -90), 0, -1);
    close(rotate(3, 4, 0), 3, 4);
  });

  it("keeps the length and turns by the given angle", () => {
    const r = rotate(3, 4, 42);
    expect(Math.hypot(r.x, r.y)).toBeCloseTo(5, 9);
    const turned = Math.atan2(r.y, r.x) - Math.atan2(4, 3);
    expect((turned * 180) / Math.PI).toBeCloseTo(42, 9);
  });
});

describe("phaseSchedule / angleAt", () => {
  const phases = phaseSchedule(42);

  it("is baseline 5 s, rotated 10 s at the plan angle, washout 5 s, back to back", () => {
    expect(phases.map((p) => p.phase)).toEqual(["baseline", "rotated", "washout"]);
    expect(phases.map((p) => p.angle_deg)).toEqual([0, 42, 0]);
    expect(phases[0].t0).toBe(0);
    expect(phases[1].t0).toBe(phases[0].t1);
    expect(phases[2].t0).toBe(phases[1].t1);
    expect(phases[2].t1).toBe(TOTAL_MS);
    expect(phases[1].t1 - phases[1].t0).toBeGreaterThanOrEqual(4000); // mirrorHand.js minimum
    expect(phases[2].t1 - phases[2].t0).toBeGreaterThanOrEqual(1500); // aftereffect window
  });

  it("rotates only inside the rotated phase (half-open bounds)", () => {
    expect(angleAt(phases, 0)).toBe(0);
    expect(angleAt(phases, 4999)).toBe(0);
    expect(angleAt(phases, 5000)).toBe(42);
    expect(angleAt(phases, 14999)).toBe(42);
    expect(angleAt(phases, 15000)).toBe(0);
    expect(angleAt(phases, TOTAL_MS + 10)).toBe(0);
    expect(angleAt(phases, -5)).toBe(0);
  });
});

describe("clampToArea / stepCursor", () => {
  it("clamps to the square", () => {
    expect(clampToArea(-3, 300)).toEqual({ x: 0, y: PATH_SIZE });
    expect(clampToArea(10, 20)).toEqual({ x: 10, y: 20 });
  });

  it("scales the hand movement, then rotates it by the phase angle", () => {
    close(stepCursor({ x: 100, y: 100 }, 20, 0, 0, 0.5), 110, 100);
    close(stepCursor({ x: 100, y: 100 }, 20, 0, 90, 0.5), 100, 110);
    close(stepCursor({ x: 100, y: 100 }, 0, -20, 90, 0.5), 110, 100);
  });

  it("stops at the edge while the hand keeps going", () => {
    expect(stepCursor({ x: 250, y: 5 }, 100, -100, 0, 1)).toEqual({ x: PATH_SIZE, y: 0 });
  });
});

describe("validAngle", () => {
  it("accepts the plan's 30–60° and rejects junk", () => {
    expect(validAngle(30)).toBe(true);
    expect(validAngle(-45)).toBe(true);
    for (const a of [0, NaN, Infinity, 90, "40", null, undefined]) expect(validAngle(a)).toBe(false);
  });
});

describe("makeLoop", () => {
  it("is a closed loop inside the square with a margin", () => {
    for (let seed = 1; seed <= 50; seed++) {
      const path = makeLoop(makeRng(seed));
      expect(path.length).toBe(121);
      expect(path[0]).toEqual(path[path.length - 1]);
      for (const p of path) {
        expect(p.x).toBeGreaterThan(0.1 * PATH_SIZE);
        expect(p.x).toBeLessThan(0.9 * PATH_SIZE);
        expect(p.y).toBeGreaterThan(0.1 * PATH_SIZE);
        expect(p.y).toBeLessThan(0.9 * PATH_SIZE);
      }
    }
  });

  it("is smooth (no jumps) and differs per session", () => {
    const path = makeLoop(makeRng(7));
    for (let i = 1; i < path.length; i++) {
      expect(Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y)).toBeLessThan(8);
    }
    expect(makeLoop(makeRng(8))[0]).not.toEqual(path[0]);
  });
});

/* ---------------------------------------------------------------------------------------------
   End to end through the component's maths: hand movements → stepCursor → mirrorHand.js.
   --------------------------------------------------------------------------------------------- */

const SCALE = PATH_SIZE / 400; // a 400 px wide tracing area

/** Replays a recorded displayed trace as hand movements (undoing the rotation), then through stepCursor. */
function replayThroughPipeline(displayed: CursorSample[], phases: Phase[]): CursorSample[] {
  let pos: Point = { x: displayed[0].x, y: displayed[0].y };
  const out: CursorSample[] = [{ t: displayed[0].t, ...pos }];
  for (let i = 1; i < displayed.length; i++) {
    const s = displayed[i];
    const deg = angleAt(phases, s.t);
    const hand = rotate((s.x - displayed[i - 1].x) / SCALE, (s.y - displayed[i - 1].y) / SCALE, -deg);
    pos = stepCursor(pos, hand.x, hand.y, deg, SCALE);
    out.push({ t: s.t, ...pos });
  }
  return out;
}

/**
 * A simulated person moving the HAND (in screen px), where only stepCursor applies the rotation.
 * The hand aims at a point ahead on the path, minus an internal estimate `c` of the rotation that
 * is updated from the error the person sees (state-space adaptation, as in synthetic.js).
 */
function simulateHand(path: Point[], phases: Phase[], adapt: boolean, seed = 3): CursorSample[] {
  const rng = makeRng(seed);
  const cum = [0];
  for (let i = 1; i < path.length; i++) cum.push(cum[i - 1] + Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y));
  const total = cum[cum.length - 1];
  const nearestS = (p: Point) => {
    let best = { d: Infinity, s: 0 };
    for (let i = 0; i < path.length - 1; i++) {
      const a = path[i];
      const b = path[i + 1];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len2 = dx * dx + dy * dy;
      const u = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
      const d = Math.hypot(a.x + u * dx - p.x, a.y + u * dy - p.y);
      if (d < best.d) best = { d, s: cum[i] + u * Math.sqrt(len2) };
    }
    return best.s;
  };
  const pointAt = (s: number) => {
    s = ((s % total) + total) % total;
    let i = 1;
    while (i < cum.length - 1 && cum[i] < s) i++;
    const f = (s - cum[i - 1]) / (cum[i] - cum[i - 1] || 1);
    return { x: path[i - 1].x + (path[i].x - path[i - 1].x) * f, y: path[i - 1].y + (path[i].y - path[i - 1].y) * f };
  };

  let pos: Point = { ...path[0] };
  let c = 0;
  let errSum = 0;
  let errN = 0;
  const out: CursorSample[] = [];
  for (let t = 0; t < TOTAL_MS; t += 8) {
    const aim = pointAt(nearestS(pos) + 0.1 * PATH_SIZE);
    const desired = Math.atan2(aim.y - pos.y, aim.x - pos.x);
    const handDir = desired - c + 0.05 * (rng() - 0.5);
    const speedPx = (130 / SCALE) * 0.008; // 130 path units per second
    const before = pos;
    pos = stepCursor(pos, speedPx * Math.cos(handDir), speedPx * Math.sin(handDir), angleAt(phases, t), SCALE);
    const seen = Math.atan2(pos.y - before.y, pos.x - before.x);
    errSum += Math.atan2(Math.sin(seen - desired), Math.cos(seen - desired));
    errN++;
    if (adapt && t % 96 === 0) {
      c = 0.998 * c + 0.012 * (errSum / errN);
      errSum = 0;
      errN = 0;
    }
    out.push({ t, ...pos });
  }
  return out;
}

describe("pipeline: hand movements → displayed cursor → features", () => {
  it("a synthetic human trace (synthetic.js humanMirror) replayed through stepCursor keeps its learning curve", () => {
    const path = makeMirrorPath(11);
    const phases = phaseSchedule(45);
    const displayed = humanMirror(path, phases, 11) as CursorSample[];
    const cursor = replayThroughPipeline(displayed, phases);
    const f = extractMirrorHandFeatures({ path, cursor, phases });
    expect(f.learning_rate).toBeGreaterThan(0);
    expect(f.learning_rate).toBeLessThan(1);
    expect(f.aftereffect).toBeGreaterThan(0);
  });

  it("an adapting hand on our loop shows learning in (0, 1) and a positive aftereffect", () => {
    for (const angle of [30, 45, 60]) {
      const path = makeLoop(makeRng(angle));
      const phases = phaseSchedule(angle);
      const f = extractMirrorHandFeatures({ path, cursor: simulateHand(path, phases, true), phases });
      expect(f.learning_rate).toBeGreaterThan(0);
      expect(f.learning_rate).toBeLessThan(1);
      expect(f.aftereffect).toBeGreaterThan(0);
    }
  });

  it("the rotation stepCursor applies is the one mirrorHand.js measures (same sign, same size)", () => {
    const path = makeLoop(makeRng(5));
    const phases = phaseSchedule(40);
    // A hand that never adapts: the displayed error in the rotated phase is the full rotation, positive.
    const d = extractMirrorHandFeatures({ path, cursor: simulateHand(path, phases, false), phases }, { diagnostics: true }) as {
      early_err: number;
      learning_rate: number;
      aftereffect: number;
    };
    expect(d.early_err).toBeGreaterThan(0.5);
    expect(Math.abs(d.learning_rate)).toBeLessThan(0.2);
    expect(Math.abs(d.aftereffect)).toBeLessThan(0.15);
  });
});
