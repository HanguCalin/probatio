// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Session } from "@/lib/api/types";
import Test from "./index";
import { PATH_SIZE, TOTAL_MS, type Point } from "./mirror";

const session: Session = { session_id: "s1", nonce: "n", plan: [{ test: "mirror_hand", params: { angle_deg: 40 } }], traps: [] };

function setup(angle_deg: number = 40) {
  const onComplete = vi.fn();
  const onSkip = vi.fn();
  render(
    <Test
      params={{ angle_deg }}
      session={session}
      device="laptop"
      reducedMotion={false}
      onComplete={onComplete}
      onSkip={onSkip}
    />,
  );
  return { onComplete, onSkip };
}

const finePointer = (fine: boolean) => {
  window.matchMedia = vi.fn().mockImplementation((q: string) => ({ matches: fine, media: q })) as typeof window.matchMedia;
};

const fakeClock = () =>
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame", "performance"] });

/** jsdom has no PointerEvent: a MouseEvent named pointermove with a pointerType does the job. */
function move(clientX: number, clientY: number, pointerType = "mouse") {
  const e = new MouseEvent("pointermove", { clientX, clientY, bubbles: true });
  Object.defineProperty(e, "pointerType", { value: pointerType });
  act(() => {
    window.dispatchEvent(e);
  });
}

const tick = (ms = 16) =>
  act(() => {
    vi.advanceTimersByTime(ms);
  });

/** The displayed cursor (the only circle while running; jsdom has no layout, so 1 px = 1 path unit). */
const cursor = (): Point | null => {
  const c = document.querySelector("[data-testid='mirror-area'] svg circle");
  return c ? { x: Number(c.getAttribute("cx")), y: Number(c.getAttribute("cy")) } : null;
};

function pathFromSvg(): Point[] {
  const d = document.querySelector("[data-testid='mirror-area'] svg path[stroke='var(--color-muted)']")!.getAttribute("d")!;
  return d
    .replace(" Z", "")
    .split(/ (?=[ML])/)
    .map((s) => {
      const [x, y] = s.slice(1).split(" ").map(Number);
      return { x, y };
    });
}

/**
 * A person tracing through the no-lock path: each frame they look at the displayed cursor, aim a
 * little ahead on the loop, and move the hand that way minus their estimate of the rotation,
 * which they slowly learn from the error they see.
 */
function traceLikeAPerson(path: Point[]) {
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
      const l2 = dx * dx + dy * dy || 1;
      const u = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
      const d = Math.hypot(a.x + u * dx - p.x, a.y + u * dy - p.y);
      if (d < best.d) best = { d, s: cum[i] + u * Math.sqrt(l2) };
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

  let hx = 300;
  let hy = 300;
  let c = 0;
  let errSum = 0;
  let n = 0;
  let prev: { pos: Point; desired: number } | null = null;
  move(hx, hy); // first event only seeds the no-lock deltas
  for (let t = 0; t < TOTAL_MS + 200; t += 16) {
    tick(16);
    const pos = cursor();
    if (!pos) break; // test over
    const aim = pointAt(nearestS(pos) + 0.1 * PATH_SIZE);
    const desired = Math.atan2(aim.y - pos.y, aim.x - pos.x);
    hx += 2.2 * Math.cos(desired - c);
    hy += 2.2 * Math.sin(desired - c);
    move(hx, hy);
    if (prev) {
      const seen = Math.atan2(pos.y - prev.pos.y, pos.x - prev.pos.x);
      errSum += Math.atan2(Math.sin(seen - prev.desired), Math.cos(seen - prev.desired));
      if (++n >= 6) {
        c = 0.998 * c + 0.012 * (errSum / n);
        errSum = 0;
        n = 0;
      }
    }
    prev = { pos, desired };
  }
}

beforeEach(() => finePointer(true));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Mirror Hand test", () => {
  it("on a touch-only device offers only Skip", () => {
    finePointer(false);
    const { onSkip } = setup();
    expect(screen.getByText(/needs a mouse or a trackpad/)).toBeTruthy();
    expect(screen.queryByTestId("mirror-area")).toBeNull();
    fireEvent.click(screen.getByTestId("test-skip-btn"));
    expect(onSkip).toHaveBeenCalledTimes(1);
  });

  it("with a broken angle offers only Skip", () => {
    const { onSkip, onComplete } = setup(Number.NaN);
    expect(screen.queryByTestId("mirror-area")).toBeNull();
    fireEvent.click(screen.getByTestId("test-skip-btn"));
    expect(onSkip).toHaveBeenCalledTimes(1);
    expect(onComplete).not.toHaveBeenCalled();
  });

  it("a person tracing (no pointer lock) completes once with both features and ~20 s duration", () => {
    fakeClock();
    const { onComplete, onSkip } = setup();
    const path = pathFromSvg();
    fireEvent.click(screen.getByRole("button", { name: "Start tracing" }));
    traceLikeAPerson(path);
    tick(500);

    expect(onSkip).not.toHaveBeenCalled();
    expect(onComplete).toHaveBeenCalledTimes(1);
    const { features, client_duration_ms } = onComplete.mock.calls[0][0];
    expect(Object.keys(features).sort()).toEqual(["aftereffect", "learning_rate"]);
    expect(Number.isFinite(features.learning_rate)).toBe(true);
    expect(Number.isFinite(features.aftereffect)).toBe(true);
    expect(features.learning_rate).toBeGreaterThan(0);
    expect(features.aftereffect).toBeGreaterThan(0);
    expect(client_duration_ms).toBeGreaterThanOrEqual(TOTAL_MS);
    expect(client_duration_ms).toBeLessThan(TOTAL_MS + 100);

    // Skip after the end does nothing.
    fireEvent.click(screen.getByTestId("test-skip-btn"));
    expect(onSkip).not.toHaveBeenCalled();
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it("ignores touch moves and drops a single jump over 200 px", () => {
    fakeClock();
    setup();
    fireEvent.click(screen.getByRole("button", { name: "Start tracing" }));
    tick();
    const start = cursor()!;

    move(300, 300, "touch");
    move(340, 300, "touch");
    tick();
    expect(cursor()).toEqual(start);

    move(300, 300); // seeds
    move(600, 300); // 300 px in one event: dropped
    tick();
    expect(cursor()).toEqual(start);

    move(610, 300); // measured from where the pointer really is now
    tick();
    expect(cursor()!.x).toBeCloseTo(Math.min(PATH_SIZE, start.x + 10), 1);
    expect(cursor()!.y).toBeCloseTo(start.y, 1);
  });

  it("shows the area and Skip before Start; Skip during the test calls onSkip once and never onComplete", () => {
    fakeClock();
    const { onComplete, onSkip } = setup();
    expect(screen.getByTestId("mirror-area")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Start tracing" }));
    expect(screen.getByTestId("mirror-area").className).toContain("cursor-none");
    fireEvent.click(screen.getByTestId("test-skip-btn"));
    fireEvent.click(screen.getByTestId("test-skip-btn"));
    tick(TOTAL_MS + 500);
    expect(onSkip).toHaveBeenCalledTimes(1);
    expect(onComplete).not.toHaveBeenCalled();
  });

  it("with no hand movement, the test ends after the time runs out as a skip (no features to send)", () => {
    fakeClock();
    const { onComplete, onSkip } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Start tracing" }));
    tick(TOTAL_MS - 100);
    expect(onSkip).not.toHaveBeenCalled();
    tick(600);
    expect(onSkip).toHaveBeenCalledTimes(1);
    expect(onComplete).not.toHaveBeenCalled();
  });
});
