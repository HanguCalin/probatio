import { describe, expect, it, vi } from "vitest";
import type { PursuitSocket } from "@/lib/api/client";
import { encodeFrame, FRAME_SIZE, MESSAGE_BYTES } from "@/lib/api/pursuitFrames";
import { makeTargetPath, humanPursuit, perfectBot } from "@/lib/features/synthetic.js";
import { pursuitFeatures } from "./features";
import { watchPursuit } from "./run";
import { buildTarget, decodeFrame, normalisePointer, paintFrame, parseEnd, type FrameRecord, type PathPoint } from "./stream";

// A pattern with a known answer per pixel, asymmetric in x and y so swapped axes or bit order show up.
const pattern = (x: number, y: number) => (x * 7 + y * 3) % 5 === 0 || (x === 255 && y === 0);

describe("decodeFrame", () => {
  it("round-trips encodeFrame: little-endian header, MSB-leftmost bits, 1 = white", () => {
    const f = decodeFrame(encodeFrame(0x01020304, 0xa0b0c0d0, pattern));
    expect(f).not.toBeNull();
    expect(f!.index).toBe(0x01020304);
    expect(f!.serverMs).toBe(0xa0b0c0d0);
    expect(f!.bits.length).toBe(8192);
    for (let y = 0; y < FRAME_SIZE; y++) {
      for (let x = 0; x < FRAME_SIZE; x++) {
        const bit = (f!.bits[y * 32 + (x >> 3)] >> (7 - (x & 7))) & 1;
        expect(bit, `pixel ${x},${y}`).toBe(pattern(x, y) ? 1 : 0);
      }
    }
  });

  it("reads the header bytes as little-endian", () => {
    const buf = new ArrayBuffer(MESSAGE_BYTES);
    new Uint8Array(buf).set([5, 0, 0, 0, 0x10, 0x27, 0, 0]); // index 5, 10,000 ms
    expect(decodeFrame(buf)).toMatchObject({ index: 5, serverMs: 10000 });
  });

  it("ignores anything that is not exactly one frame", () => {
    expect(decodeFrame(new ArrayBuffer(MESSAGE_BYTES - 1))).toBeNull();
    expect(decodeFrame(new ArrayBuffer(MESSAGE_BYTES + 1))).toBeNull();
    expect(decodeFrame(new ArrayBuffer(0))).toBeNull();
    expect(decodeFrame("hello")).toBeNull();
    expect(decodeFrame(null)).toBeNull();
    expect(decodeFrame(new Uint8Array(MESSAGE_BYTES))).toBeNull();
  });
});

describe("paintFrame", () => {
  it("paints bit 1 as `on` and bit 0 as `off`, row-major, opaque", () => {
    const f = decodeFrame(encodeFrame(0, 0, pattern))!;
    const px = new Uint8ClampedArray(FRAME_SIZE * FRAME_SIZE * 4);
    paintFrame(f.bits, px, [250, 251, 252], [1, 2, 3]);
    for (const [x, y] of [[0, 0], [1, 0], [5, 0], [255, 0], [0, 5], [2, 3], [254, 255]]) {
      const o = (y * FRAME_SIZE + x) * 4;
      expect([...px.slice(o, o + 4)], `pixel ${x},${y}`).toEqual(pattern(x, y) ? [250, 251, 252, 255] : [1, 2, 3, 255]);
    }
  });
});

describe("parseEnd", () => {
  it("reads a well-formed end message", () => {
    const msg = JSON.stringify({ type: "end", frames: 2, path: [{ index: 0, x: 0.5, y: 0.25 }, { index: 1, x: 0.6, y: 0.3 }] });
    expect(parseEnd(msg)).toEqual({ type: "end", frames: 2, path: [{ index: 0, x: 0.5, y: 0.25 }, { index: 1, x: 0.6, y: 0.3 }] });
  });

  it("ignores malformed messages safely", () => {
    expect(parseEnd("not json {")).toBeNull();
    expect(parseEnd("null")).toBeNull();
    expect(parseEnd("42")).toBeNull();
    expect(parseEnd(JSON.stringify({ type: "start", path: [] }))).toBeNull();
    expect(parseEnd(JSON.stringify({ type: "end" }))).toBeNull();
    expect(parseEnd(new ArrayBuffer(4))).toBeNull();
  });

  it("drops malformed path entries but keeps the good ones", () => {
    const msg = JSON.stringify({
      type: "end",
      frames: 3,
      path: [{ index: 0, x: 0.1, y: 0.2 }, null, { index: 1.5, x: 0, y: 0 }, { index: 2, x: "0.3", y: 0.4 }, { index: 3, x: 0.3, y: 0.4 }],
    });
    expect(parseEnd(msg)?.path).toEqual([{ index: 0, x: 0.1, y: 0.2 }, { index: 3, x: 0.3, y: 0.4 }]);
  });
});

describe("buildTarget", () => {
  it("matches path entries to frames by index and uses each frame's received_t", () => {
    // Frames arrive out of order and frame 2 never arrives.
    const frames: FrameRecord[] = [
      { index: 0, server_ms: 0, received_t: 100 },
      { index: 3, server_ms: 100, received_t: 210 },
      { index: 1, server_ms: 33, received_t: 140 },
    ];
    const path = [0, 1, 2, 3].map((i) => ({ index: i, x: i / 10, y: 1 - i / 10 }));
    expect(buildTarget(frames, path)).toEqual([
      { t: 100, x: 0, y: 1 },
      { t: 140, x: 0.1, y: 0.9 },
      { t: 210, x: 0.3, y: 0.7 },
    ]);
  });

  it("keeps the first arrival of a duplicated index and is empty without frames", () => {
    const frames: FrameRecord[] = [
      { index: 0, server_ms: 0, received_t: 5 },
      { index: 0, server_ms: 0, received_t: 99 },
    ];
    expect(buildTarget(frames, [{ index: 0, x: 0.5, y: 0.5 }])).toEqual([{ t: 5, x: 0.5, y: 0.5 }]);
    expect(buildTarget([], [{ index: 0, x: 0.5, y: 0.5 }])).toEqual([]);
  });
});

describe("normalisePointer", () => {
  it("maps a client position to 0–1 within the box, origin top-left", () => {
    const rect = { left: 100, top: 50, width: 400, height: 400 };
    expect(normalisePointer(100, 50, rect)).toEqual({ x: 0, y: 0 });
    expect(normalisePointer(500, 450, rect)).toEqual({ x: 1, y: 1 });
    expect(normalisePointer(200, 350, rect)).toEqual({ x: 0.25, y: 0.75 });
    expect(normalisePointer(80, 50, rect)).toEqual({ x: -0.05, y: 0 }); // past the edge: not clamped
  });

  it("returns null for an empty box", () => {
    expect(normalisePointer(1, 1, { left: 0, top: 0, width: 0, height: 0 })).toBeNull();
  });
});

/** A fake socket the test pushes messages into. */
function fakeSocket() {
  const sock: PursuitSocket & { closed: number[] } = {
    onmessage: null,
    onclose: null,
    onerror: null,
    closed: [],
    close(code = 1000) {
      this.closed.push(code);
    },
  };
  return sock;
}

describe("watchPursuit", () => {
  it("records each valid frame with received_t from the clock and reports the end once", () => {
    const sock = fakeSocket();
    let clock = 0;
    const onFrame = vi.fn();
    const onEnd = vi.fn();
    const onDrop = vi.fn();
    watchPursuit(sock, () => clock, { onFrame, onEnd, onDrop });

    clock = 40;
    sock.onmessage!({ data: encodeFrame(0, 0, () => false) });
    clock = 75;
    sock.onmessage!({ data: new ArrayBuffer(12) }); // malformed: ignored
    sock.onmessage!({ data: "garbage" }); // malformed: ignored
    sock.onmessage!({ data: encodeFrame(1, 33, () => true) });
    expect(onFrame).toHaveBeenCalledTimes(2);

    const end = { type: "end", frames: 2, path: [{ index: 0, x: 0.5, y: 0.5 }, { index: 1, x: 0.6, y: 0.5 }] };
    sock.onmessage!({ data: JSON.stringify(end) });
    sock.onmessage!({ data: JSON.stringify(end) });
    sock.onclose!({ code: 1000 });

    expect(onEnd).toHaveBeenCalledTimes(1);
    expect(onEnd.mock.calls[0][0]).toEqual({
      frames: [
        { index: 0, server_ms: 0, received_t: 40 },
        { index: 1, server_ms: 33, received_t: 75 },
      ],
      path: end.path,
    });
    expect(onDrop).not.toHaveBeenCalled();
  });

  it("a close before the end message is a drop, reported once with its code", () => {
    const sock = fakeSocket();
    const onEnd = vi.fn();
    const onDrop = vi.fn();
    watchPursuit(sock, () => 0, { onFrame: () => {}, onEnd, onDrop });
    sock.onmessage!({ data: encodeFrame(0, 0, () => false) });
    sock.onerror!({});
    sock.onclose!({ code: 1008 });
    sock.onclose!({ code: 1006 });
    sock.onmessage!({ data: JSON.stringify({ type: "end", frames: 1, path: [] }) });
    expect(onDrop).toHaveBeenCalledTimes(1);
    expect(onDrop).toHaveBeenCalledWith(1008);
    expect(onEnd).not.toHaveBeenCalled();
  });

  it("stop() closes the socket with 1000 and silences every handler", () => {
    const sock = fakeSocket();
    const onFrame = vi.fn();
    const onDrop = vi.fn();
    const run = watchPursuit(sock, () => 0, { onFrame, onEnd: () => {}, onDrop });
    run.stop();
    expect(sock.closed).toEqual([1000]);
    sock.onmessage!({ data: encodeFrame(0, 0, () => false) });
    sock.onclose!({ code: 1000 });
    expect(onFrame).not.toHaveBeenCalled();
    expect(onDrop).not.toHaveBeenCalled();
  });
});

describe("pursuitFeatures", () => {
  // A 10 s stream at 30 fps whose frames arrive with a steady 40 ms network delay, and a hand that
  // follows the shape as displayed. Positions normalised by the 256 px frame.
  const path = makeTargetPath(7);
  const frames: FrameRecord[] = [];
  const pathPoints: PathPoint[] = [];
  for (let i = 0; i < 300; i++) {
    const serverMs = (i * 1000) / 30;
    frames.push({ index: i, server_ms: Math.round(serverMs), received_t: serverMs + 40 });
    const p = path.at(serverMs);
    pathPoints.push({ index: i, x: p.x / 256, y: p.y / 256 });
  }
  const shift = (trace: { t: number; x: number; y: number }[]) =>
    trace.map((s) => ({ t: s.t + 40, x: s.x / 256, y: s.y / 256, type: "touch", event: "move" as const }));

  it("gives all four features as finite numbers for a human-like trace", () => {
    const f = pursuitFeatures(frames, pathPoints, shift(humanPursuit(path, 3)));
    expect(f).not.toBeNull();
    for (const k of ["lag_ms", "overshoot", "corrections", "err_var"]) expect(Number.isFinite(f![k])).toBe(true);
    // The hand lags the shape it sees: lag measured against received_t, not server_ms.
    expect(f!.lag_ms as number).toBeGreaterThan(80);
    expect(f!.lag_ms as number).toBeLessThan(400);
  });

  it("a pointer that copies the displayed path 200 ms late gives lag ≈ 200 ms", () => {
    const f = pursuitFeatures(frames, pathPoints, shift(perfectBot(path, 1, { lagMs: 200 })));
    expect(f!.lag_ms as number).toBeGreaterThan(180);
    expect(f!.lag_ms as number).toBeLessThan(220);
  });

  it("is null when the user never touched", () => {
    expect(pursuitFeatures(frames, pathPoints, [])).toBeNull();
  });

  it("is null when no frame arrived (nothing to match the path to)", () => {
    expect(pursuitFeatures([], pathPoints, shift(humanPursuit(path, 3)))).toBeNull();
  });
});
