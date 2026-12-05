// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Session } from "@/lib/api/types";

const vision = vi.hoisted(() => {
  const close = vi.fn();
  return {
    close,
    loadFaceDetector: vi.fn(() =>
      Promise.resolve({ detector: { close }, delegate: "CPU" as const, makeCpu: () => Promise.reject(new Error("n/a")) }),
    ),
  };
});
vi.mock("@/lib/vision/mediapipe", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/vision/mediapipe")>()),
  loadFaceDetector: vision.loadFaceDetector,
}));

const runMock = vi.hoisted(() => ({
  fake: null as null | ((cb: { onRunning(): void; onDone(f: object, ms: number): void }) => void),
  cfg: null as null | ((cfg: { fadeMs: number }) => void),
}));
vi.mock("./run", async (importOriginal) => {
  const real = await importOriginal<typeof import("./run")>();
  return {
    ...real,
    createLightMoveRun: (cfg: Parameters<typeof real.createLightMoveRun>[0], cb: Parameters<typeof real.createLightMoveRun>[1]) => {
      const fake = runMock.fake;
      if (!fake) return real.createLightMoveRun(cfg, cb);
      runMock.cfg?.(cfg);
      return { start: async () => fake(cb), dispose: () => {} };
    },
  };
});

import LightMoveTest from "./index";

const params = {
  schedule: [
    { t: 0, hue: 200 },
    { t: 1500, hue: 120 },
  ],
};
const session: Session = { session_id: "s", nonce: "n", plan: [{ test: "light_move", params }], traps: [] };

function setup() {
  const onComplete = vi.fn();
  const onSkip = vi.fn();
  const view = render(
    <LightMoveTest
      params={params}
      session={session}
      device="phone"
      reducedMotion={false}
      onComplete={onComplete}
      onSkip={onSkip}
    />,
  );
  return { onComplete, onSkip, ...view };
}

beforeEach(() => {
  runMock.fake = null;
  runMock.cfg = null;
  HTMLMediaElement.prototype.pause = () => {};
  vision.close.mockClear();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Light & Move", () => {
  it("shows the colour warning, a Start button and the skip button", () => {
    setup();
    expect(screen.getByText(/The screen will slowly change colour/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Start" })).toBeTruthy();
    expect(screen.getByTestId("test-skip-btn")).toBeTruthy();
  });

  it("survives missing params: skip button shown, Start gives the notice, then one skip", async () => {
    vi.useFakeTimers();
    const onSkip = vi.fn();
    const onComplete = vi.fn();
    render(
      <LightMoveTest params={{} as never} session={session} device="phone" reducedMotion={false} onComplete={onComplete} onSkip={onSkip} />,
    );
    expect(screen.getByTestId("test-skip-btn")).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Start" }));
    });
    expect(screen.getByText(/couldn't measure this one/)).toBeTruthy();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    expect(onSkip).toHaveBeenCalledTimes(1);
    expect(onComplete).not.toHaveBeenCalled();
  });

  it("skips once, however often the skip button is tapped", () => {
    const { onSkip, onComplete } = setup();
    fireEvent.click(screen.getByTestId("test-skip-btn"));
    fireEvent.click(screen.getByTestId("test-skip-btn"));
    expect(onSkip).toHaveBeenCalledTimes(1);
    expect(onComplete).not.toHaveBeenCalled();
  });

  it("without a camera API: says so, then skips (nothing completed)", async () => {
    vi.useFakeTimers();
    const { onSkip, onComplete } = setup();
    Object.defineProperty(navigator, "mediaDevices", { value: undefined, configurable: true });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Start" }));
    });
    expect(screen.getByText(/can't open the camera/)).toBeTruthy();
    expect(onSkip).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    expect(onSkip).toHaveBeenCalledTimes(1);
    expect(onComplete).not.toHaveBeenCalled();
  });

  it("when the camera is refused: says so, then skips", async () => {
    vi.useFakeTimers();
    const getUserMedia = vi.fn(() => Promise.reject(new DOMException("no", "NotAllowedError")));
    Object.defineProperty(navigator, "mediaDevices", { value: { getUserMedia }, configurable: true });
    const { onSkip } = setup();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Start" }));
    });
    expect(getUserMedia).toHaveBeenCalledWith(expect.objectContaining({ video: expect.objectContaining({ facingMode: "user" }) }));
    expect(screen.getByText(/couldn't open the front camera/)).toBeTruthy();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    expect(onSkip).toHaveBeenCalledTimes(1);
  });

  it("hands the three features to onComplete once, and only them", async () => {
    runMock.fake = (cb) => {
      cb.onRunning();
      cb.onDone({ color_corr: 0.9, color_lag_ms: 150, size_motion_corr: 0.8 }, 12010);
      cb.onDone({ color_corr: 0.9, color_lag_ms: 150, size_motion_corr: 0.8 }, 12010);
    };
    const { onComplete, onSkip } = setup();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Start" }));
    });
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(onComplete).toHaveBeenCalledWith({
      features: { color_corr: 0.9, color_lag_ms: 150, size_motion_corr: 0.8 },
      client_duration_ms: 12010,
    });
    fireEvent.click(screen.getByTestId("test-skip-btn"));
    expect(onSkip).not.toHaveBeenCalled();
  });

  it("cross-fades (and models the fade) only under reduced motion", async () => {
    for (const reducedMotion of [false, true]) {
      let fadeMs = -1;
      runMock.fake = (cb) => cb.onRunning();
      runMock.cfg = (c) => (fadeMs = c.fadeMs);
      const view = render(
        <LightMoveTest params={params} session={session} device="phone" reducedMotion={reducedMotion} onComplete={vi.fn()} onSkip={vi.fn()} />,
      );
      await act(async () => {
        fireEvent.click(view.getByRole("button", { name: "Start" }));
      });
      const overlay = view.container.firstElementChild as HTMLElement;
      expect(fadeMs).toBe(reducedMotion ? 300 : 0);
      expect(overlay.style.transition).toBe(reducedMotion ? "background-color 300ms linear" : "none");
      view.unmount();
    }
  });

  it("skips (not completes) when a feature is NaN", async () => {
    vi.useFakeTimers();
    runMock.fake = (cb) => cb.onDone({ color_corr: Number.NaN, color_lag_ms: 150, size_motion_corr: 0.8 }, 12000);
    const { onComplete, onSkip } = setup();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Start" }));
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    expect(onComplete).not.toHaveBeenCalled();
    expect(onSkip).toHaveBeenCalledTimes(1);
  });

  it("closes the face detector on unmount and never skips after it", async () => {
    vi.useFakeTimers();
    Object.defineProperty(navigator, "mediaDevices", { value: undefined, configurable: true });
    const { onSkip, unmount } = setup();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Start" }));
    });
    unmount();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    expect(vision.close).toHaveBeenCalled();
    expect(onSkip).not.toHaveBeenCalled();
  });
});
