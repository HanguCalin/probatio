// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Session } from "@/lib/api/types";
import HandOverFace from "./index";

const NO_FACE = { faceLandmarks: [] };
const A_FACE = {
  faceLandmarks: [Array.from({ length: 478 }, (_, i) => ({ x: 0.35 + 0.003 * (i % 100), y: 0.3 + 0.003 * ((i * 7) % 100), z: 0 }))],
};
const NO_HANDS = { landmarks: [], handedness: [] };

const vision = vi.hoisted(() => ({
  faceResult: { faceLandmarks: [] as unknown[] },
  stream: {
    getTracks: () => [],
    getVideoTracks: () => [{ addEventListener: (_: string, cb: () => void) => (vision.onEnded = cb) }],
  },
  onEnded: () => {},
  startCamera: vi.fn(),
  stopCamera: vi.fn(),
  startFrameLoop: vi.fn(),
  loadFaceLandmarker: vi.fn(),
  loadHandLandmarker: vi.fn(),
  closeLandmarkers: vi.fn(),
}));
vi.mock("@/lib/vision/camera", () => ({
  startCamera: vision.startCamera,
  stopCamera: vision.stopCamera,
  startFrameLoop: vision.startFrameLoop,
}));
vi.mock("@/lib/vision/mediapipe", async (orig) => ({
  ...(await orig<typeof import("@/lib/vision/mediapipe")>()),
  loadFaceLandmarker: vision.loadFaceLandmarker,
  loadHandLandmarker: vision.loadHandLandmarker,
  closeLandmarkers: vision.closeLandmarkers,
}));

const session: Session = { session_id: "s", nonce: "n", plan: [], traps: [] };

function setup(commands = ["touch_nose", "turn_head_left_right"]) {
  const onComplete = vi.fn();
  const onSkip = vi.fn();
  const view = render(
    <HandOverFace
      params={{ commands }}
      session={session}
      device="laptop"
      reducedMotion={false}
      onComplete={onComplete}
      onSkip={onSkip}
    />,
  );
  return { onComplete, onSkip, ...view };
}

const start = () => fireEvent.click(screen.getByRole("button", { name: "Start" }));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "performance"] });
  vi.spyOn(console, "error").mockImplementation(() => {});
  vision.faceResult = NO_FACE;
  vision.startCamera.mockResolvedValue(vision.stream);
  vision.loadFaceLandmarker.mockResolvedValue({ detectForVideo: () => vision.faceResult });
  vision.loadHandLandmarker.mockResolvedValue({ detectForVideo: () => NO_HANDS });
  // ~30 fps of frames while the loop runs.
  vision.startFrameLoop.mockImplementation((_video: unknown, onFrame: (now: number) => void) => {
    const id = setInterval(() => onFrame(performance.now()), 33);
    return () => clearInterval(id);
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe("HandOverFace", () => {
  it("shows the intro, preloads the models, and the skip button skips once", () => {
    const { onSkip, onComplete } = setup();
    expect(screen.getByText(/Each instruction stays up for 3 seconds/)).toBeTruthy();
    expect(vision.loadFaceLandmarker).toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("test-skip-btn"));
    fireEvent.click(screen.getByTestId("test-skip-btn"));
    expect(onSkip).toHaveBeenCalledTimes(1);
    expect(onComplete).not.toHaveBeenCalled();
  });

  it("runs both commands and completes with all four features", async () => {
    vision.faceResult = A_FACE;
    const { onComplete, onSkip } = setup();
    start();
    await act(() => vi.advanceTimersByTimeAsync(500));
    expect(screen.getByRole("status").textContent).toBe("Touch your nose");
    await act(() => vi.advanceTimersByTimeAsync(3000));
    expect(screen.getByRole("status").textContent).toBe("Turn your head left, then right");
    await act(() => vi.advanceTimersByTimeAsync(3500));
    expect(onSkip).not.toHaveBeenCalled();
    expect(onComplete).toHaveBeenCalledTimes(1);
    const { features, client_duration_ms } = onComplete.mock.calls[0][0];
    expect(Object.keys(features).sort()).toEqual(["gesture_ok", "landmark_glitch", "onset_ms", "overlap"]);
    expect(features.gesture_ok).toBe(false); // nobody moved
    expect(features.onset_ms).toBe(3000);
    expect(client_duration_ms).toBeGreaterThanOrEqual(6000);
    expect(vision.stopCamera).toHaveBeenCalled();
    expect(vision.closeLandmarkers).toHaveBeenCalled();
  });

  it("no face in view: a friendly line, then skip", async () => {
    const { onSkip, onComplete } = setup();
    start();
    await act(() => vi.advanceTimersByTimeAsync(8500));
    expect(screen.getByRole("status").textContent).toContain("couldn't see a face");
    await act(() => vi.advanceTimersByTimeAsync(3000));
    expect(onSkip).toHaveBeenCalledTimes(1);
    expect(onComplete).not.toHaveBeenCalled();
  });

  it("camera denied: a friendly line, then skip", async () => {
    vision.startCamera.mockRejectedValue(new DOMException("denied", "NotAllowedError"));
    const { onSkip } = setup();
    start();
    await act(() => vi.advanceTimersByTimeAsync(100));
    expect(screen.getByRole("status").textContent).toContain("couldn't open the camera");
    await act(() => vi.advanceTimersByTimeAsync(3000));
    expect(onSkip).toHaveBeenCalledTimes(1);
  });

  it("models fail to load: a friendly line, then skip", async () => {
    vision.loadHandLandmarker.mockRejectedValue(new Error("offline"));
    const { onSkip } = setup();
    start();
    await act(() => vi.advanceTimersByTimeAsync(100));
    expect(screen.getByRole("status").textContent).toContain("couldn't load");
    await act(() => vi.advanceTimersByTimeAsync(3000));
    expect(onSkip).toHaveBeenCalledTimes(1);
  });

  it("only unknown commands: a notice, then skip", async () => {
    const { onSkip } = setup(["wave_hello"]);
    expect(screen.getByRole("status").textContent).toContain("isn't available");
    expect(screen.queryByRole("button", { name: "Start" })).toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(3000));
    expect(onSkip).toHaveBeenCalledTimes(1);
  });

  it("malformed params (no commands): renders, shows the skip button, skips once", async () => {
    const onSkip = vi.fn();
    render(
      <HandOverFace params={{} as never} session={session} device="laptop" reducedMotion={false} onComplete={vi.fn()} onSkip={onSkip} />,
    );
    fireEvent.click(screen.getByTestId("test-skip-btn"));
    await act(() => vi.advanceTimersByTimeAsync(3000));
    expect(onSkip).toHaveBeenCalledTimes(1);
  });

  it("camera opens but never delivers a frame: after the timeout, a friendly line, then skip; the late stream is stopped", async () => {
    let resolveCamera: (s: unknown) => void = () => {};
    vision.startCamera.mockReturnValue(new Promise((r) => (resolveCamera = r)));
    const { onSkip } = setup();
    start();
    await act(() => vi.advanceTimersByTimeAsync(10_500));
    expect(screen.getByRole("status").textContent).toContain("couldn't open the camera");
    await act(async () => resolveCamera(vision.stream));
    expect(vision.stopCamera.mock.calls.some((c) => c[0] === vision.stream)).toBe(true);
    await act(() => vi.advanceTimersByTimeAsync(3000));
    expect(onSkip).toHaveBeenCalledTimes(1);
    expect(vision.startFrameLoop).not.toHaveBeenCalled();
  });

  it("unmounting mid-test stops the camera and loop and calls nothing", async () => {
    vision.faceResult = A_FACE;
    const stopLoop = vi.fn();
    vision.startFrameLoop.mockReturnValue(stopLoop);
    const { onSkip, onComplete, unmount } = setup();
    start();
    await act(() => vi.advanceTimersByTimeAsync(50));
    unmount();
    expect(stopLoop).toHaveBeenCalled();
    expect(vision.stopCamera.mock.calls.some((c) => c[0] === vision.stream)).toBe(true);
    expect(vision.closeLandmarkers).toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(onSkip).not.toHaveBeenCalled();
    expect(onComplete).not.toHaveBeenCalled();
  });

  it("face found, then gone for every command: skip, not a bot-like result", async () => {
    let calls = 0; // a face in the 3 frames that start the test, then none
    vision.loadFaceLandmarker.mockResolvedValue({ detectForVideo: () => (++calls <= 3 ? A_FACE : NO_FACE) });
    const { onSkip, onComplete } = setup();
    start();
    await act(() => vi.advanceTimersByTimeAsync(7500));
    expect(onComplete).not.toHaveBeenCalled();
    expect(onSkip).toHaveBeenCalledTimes(1);
  });

  it("camera drops mid-test: a friendly line, then skip", async () => {
    vision.faceResult = A_FACE;
    const { onSkip, onComplete } = setup();
    start();
    await act(() => vi.advanceTimersByTimeAsync(1500));
    act(() => vision.onEnded());
    expect(screen.getByRole("status").textContent).toContain("camera stopped");
    await act(() => vi.advanceTimersByTimeAsync(8000));
    expect(onSkip).toHaveBeenCalledTimes(1);
    expect(onComplete).not.toHaveBeenCalled();
  });

  it("every frame failing (broken GPU driver): skip with the load message", async () => {
    vision.loadFaceLandmarker.mockResolvedValue({
      detectForVideo: () => {
        throw new Error("gl lost");
      },
    });
    const { onSkip } = setup();
    start();
    await act(() => vi.advanceTimersByTimeAsync(1500));
    expect(screen.getByRole("status").textContent).toContain("couldn't load");
    await act(() => vi.advanceTimersByTimeAsync(3000));
    expect(onSkip).toHaveBeenCalledTimes(1);
  });

  it("skipped while the camera is still opening: the late stream is stopped", async () => {
    let resolveCamera: (s: unknown) => void = () => {};
    vision.startCamera.mockReturnValue(new Promise((r) => (resolveCamera = r)));
    const { onSkip } = setup();
    start();
    fireEvent.click(screen.getByTestId("test-skip-btn"));
    expect(onSkip).toHaveBeenCalledTimes(1);
    await act(async () => resolveCamera(vision.stream));
    expect(vision.stopCamera.mock.calls.some((c) => c[0] === vision.stream)).toBe(true);
    expect(vision.startFrameLoop).not.toHaveBeenCalled();
  });

  it("models never finish loading: after the timeout, a friendly line, then skip", async () => {
    vision.loadHandLandmarker.mockReturnValue(new Promise(() => {}));
    const { onSkip } = setup();
    start();
    await act(() => vi.advanceTimersByTimeAsync(29_000));
    expect(onSkip).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(1500));
    expect(screen.getByRole("status").textContent).toContain("couldn't load");
    await act(() => vi.advanceTimersByTimeAsync(3000));
    expect(onSkip).toHaveBeenCalledTimes(1);
  });

  it("too few frames analysed during the commands: skip", async () => {
    vision.faceResult = A_FACE;
    let frame = 0; // frames flow while finding the face, then nearly stop (1 in 40 gets through)
    vision.startFrameLoop.mockImplementation((_video: unknown, onFrame: (now: number) => void) => {
      const id = setInterval(() => (++frame <= 3 || frame % 40 === 0) && onFrame(performance.now()), 33);
      return () => clearInterval(id);
    });
    const { onSkip, onComplete } = setup();
    start();
    await act(() => vi.advanceTimersByTimeAsync(7000));
    expect(onComplete).not.toHaveBeenCalled();
    expect(onSkip).toHaveBeenCalledTimes(1);
  });
});
