// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import type { PursuitSocket } from "@/lib/api/client";
import type { TestResult } from "../types";
import type { Session } from "@/lib/api/types";
import { encodeFrame } from "@/lib/api/pursuitFrames";
import { humanPursuit, makeTargetPath, perfectBot } from "@/lib/features/synthetic.js";

const api = vi.hoisted(() => ({ openPursuit: vi.fn() }));
vi.mock("@/lib/api/client", () => api);

import PursuitTest from "./index";

type FakeSocket = PursuitSocket & { closed: number[] };
function fakeSocket(): FakeSocket {
  return {
    onmessage: null,
    onclose: null,
    onerror: null,
    closed: [],
    close(code = 1000) {
      this.closed.push(code);
    },
  };
}

const session: Session = { session_id: "s1", nonce: "n1", plan: [{ test: "pursuit", params: { duration_ms: 10000 } }], traps: [] };
const BLANK = encodeFrame(0, 0, () => false);
/** A frame message with the given header (the bitmap content does not matter here). */
function frame(index: number, serverMs: number): ArrayBuffer {
  const buf = BLANK.slice(0);
  const v = new DataView(buf);
  v.setUint32(0, index, true);
  v.setUint32(4, serverMs, true);
  return buf;
}

let clock = 0;
let sock: FakeSocket;
let onComplete: Mock<(r: TestResult) => void>;
let onSkip: Mock<() => void>;

beforeEach(() => {
  clock = 1000;
  sock = fakeSocket();
  api.openPursuit.mockReturnValue(sock);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  vi.spyOn(performance, "now").mockImplementation(() => clock);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
    left: 0, top: 0, width: 256, height: 256, right: 256, bottom: 256, x: 0, y: 0, toJSON: () => ({}),
  });
  onComplete = vi.fn<(r: TestResult) => void>();
  onSkip = vi.fn<() => void>();
  render(
    <PursuitTest params={{ duration_ms: 10000 }} session={session} device="laptop" reducedMotion={false} onComplete={onComplete} onSkip={onSkip} />,
  );
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  api.openPursuit.mockReset();
});

const start = () => fireEvent.click(screen.getByTestId("start-btn"));
const send = (data: ArrayBuffer | string) => act(() => sock.onmessage!({ data }));

/** Plays a 10 s stream (frames arrive 40 ms after the server sends them) with a pointer trace in 256 px units. */
function playStream({ pointer }: { pointer: "human" | "copy200" | "none" }) {
  const area = screen.getByTestId("pursuit-area");
  const path = makeTargetPath(11);
  const t0 = clock;
  const events: { t: number; run(): void }[] = [];
  for (let i = 0; i < 300; i++) {
    const serverMs = Math.round((i * 1000) / 30);
    events.push({ t: serverMs + 40, run: () => sock.onmessage!({ data: frame(i, serverMs) }) });
  }
  if (pointer !== "none") {
    const trace = pointer === "human" ? humanPursuit(path, 5) : perfectBot(path, 5, { lagMs: 200 });
    for (const s of trace) {
      events.push({ t: s.t + 40, run: () => fireEvent.pointerMove(area, { clientX: s.x, clientY: s.y, pointerType: "mouse" }) });
    }
  }
  events.sort((a, b) => a.t - b.t);
  act(() => {
    for (const e of events) {
      clock = t0 + e.t;
      e.run();
    }
  });
  const end = {
    type: "end",
    frames: 300,
    path: Array.from({ length: 300 }, (_, i) => {
      const p = path.at((i * 1000) / 30);
      return { index: i, x: p.x / 256, y: p.y / 256 };
    }),
  };
  clock = t0 + 10100;
  send(JSON.stringify(end));
  act(() => sock.onclose!({ code: 1000 }));
}

// The full-stream cases push 300 frames and ~600 pointer events through React: allow for a loaded machine.
describe("PursuitTest", { timeout: 20000 }, () => {
  it("opens one stream on Start, then completes with 4 finite features after the end message", () => {
    expect(screen.getByTestId("test-skip-btn")).toBeTruthy();
    expect(api.openPursuit).not.toHaveBeenCalled(); // nothing streams before the user starts
    start();
    expect(api.openPursuit).toHaveBeenCalledTimes(1);
    expect(api.openPursuit).toHaveBeenCalledWith(session, 10000);
    expect(screen.queryByTestId("start-btn")).toBeNull(); // no second stream
    playStream({ pointer: "human" });

    expect(onSkip).not.toHaveBeenCalled();
    expect(onComplete).toHaveBeenCalledTimes(1);
    const { features, client_duration_ms } = onComplete.mock.calls[0][0];
    expect(Object.keys(features).sort()).toEqual(["corrections", "err_var", "lag_ms", "overshoot"]);
    for (const v of Object.values(features)) expect(Number.isFinite(v)).toBe(true);
    expect(features.lag_ms).toBeGreaterThan(50);
    expect(features.lag_ms).toBeLessThan(500);
    expect(client_duration_ms).toBe(10100);
    expect(sock.closed).toContain(1000);
  });

  it("pointer positions are normalised to the area: an exact copy 200 ms late gives lag ≈ 200 and no error", () => {
    start();
    playStream({ pointer: "copy200" });
    expect(onComplete).toHaveBeenCalledTimes(1);
    const { features } = onComplete.mock.calls[0][0];
    // Raw px against a 0–1 path would give err_var ≈ 1 and overshoot in the hundreds.
    expect(features.lag_ms).toBeGreaterThan(180);
    expect(features.lag_ms).toBeLessThan(220);
    expect(features.err_var).toBeLessThan(0.05);
    expect(features.overshoot).toBeLessThan(0.05);
  });

  it("a socket that cannot even open (openPursuit throws) shows the stopped line, then skips", () => {
    api.openPursuit.mockImplementation(() => {
      throw new SyntaxError("bad URL");
    });
    start();
    expect(screen.getByRole("status").textContent).toBe("The stream stopped, so this test is skipped.");
    act(() => vi.advanceTimersByTime(30000));
    expect(onSkip).toHaveBeenCalledTimes(1);
    expect(onComplete).not.toHaveBeenCalled();
  });

  it("a completed run leaves no timer behind (the stall watchdog is cleared)", () => {
    start();
    playStream({ pointer: "human" });
    expect(onComplete).toHaveBeenCalledTimes(1);
    act(() => vi.advanceTimersByTime(60000));
    expect(onSkip).not.toHaveBeenCalled();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("a close before the end message shows a short line, then skips (no retry)", () => {
    start();
    send(frame(0, 0));
    send(frame(1, 33));
    act(() => sock.onclose!({ code: 1008 }));
    expect(screen.getByRole("status").textContent).toBe("The stream stopped, so this test is skipped.");
    expect(onSkip).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(2500));
    expect(onSkip).toHaveBeenCalledTimes(1);
    expect(onComplete).not.toHaveBeenCalled();
    expect(api.openPursuit).toHaveBeenCalledTimes(1);
  });

  it("skips when the user never followed the shape", () => {
    start();
    playStream({ pointer: "none" });
    expect(onComplete).not.toHaveBeenCalled();
    expect(screen.getByRole("status").textContent).toBe("We couldn't see you follow the shape, so this test is skipped.");
    act(() => vi.advanceTimersByTime(2500));
    expect(onSkip).toHaveBeenCalledTimes(1);
  });

  it("the skip button mid-stream closes the socket and calls onSkip once; a late end is ignored", () => {
    start();
    send(frame(0, 0));
    fireEvent.click(screen.getByTestId("test-skip-btn"));
    fireEvent.click(screen.getByTestId("test-skip-btn"));
    expect(onSkip).toHaveBeenCalledTimes(1);
    expect(sock.closed).toEqual([1000]);
    sock.onmessage!({ data: JSON.stringify({ type: "end", frames: 1, path: [{ index: 0, x: 0.5, y: 0.5 }] }) });
    sock.onclose!({ code: 1000 });
    act(() => vi.advanceTimersByTime(30000));
    expect(onComplete).not.toHaveBeenCalled();
    expect(onSkip).toHaveBeenCalledTimes(1);
  });

  it("a stream that stalls (no end, no close) is skipped after the grace period", () => {
    start();
    send(frame(0, 0));
    act(() => vi.advanceTimersByTime(10000 + 8000));
    expect(screen.getByRole("status").textContent).toBe("The stream stopped, so this test is skipped.");
    expect(sock.closed).toEqual([1000]);
    act(() => vi.advanceTimersByTime(2500));
    expect(onSkip).toHaveBeenCalledTimes(1);
  });

  it("unmounting mid-stream closes the socket and calls nothing", () => {
    start();
    send(frame(0, 0));
    cleanup();
    expect(sock.closed).toEqual([1000]);
    act(() => vi.advanceTimersByTime(30000));
    expect(onSkip).not.toHaveBeenCalled();
    expect(onComplete).not.toHaveBeenCalled();
  });
});
