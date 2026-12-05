"""Frame-differencing solver for the Motion-Noise Pursuit test (our own red team).

The shape is invisible in any single 1-bit noise frame, but its texture moves while the
background stays (almost) still. XOR-ing two consecutive frames lights up the moving shape;
a box filter + argmax gives its position. This shows why the pursuit test is scored on HOW
you follow the shape (lag, overshoot, corrections), not on finding it.

Usage
  python frame_diff.py --selftest                      # own generated frames, prints accuracy + speed
  python frame_diff.py --selftest --out trace.json     # also writes a pointer trace for pursuit.js
      --cursor exact|humanized                         # how the attacker's cursor follows the estimate
  python frame_diff.py --ws ws://localhost:8000/sessions/<id>/pursuit --nonce <nonce> [--out trace.json]
                                                       # live stream (contracts/README.md §3; needs `websockets`)

Then score the trace with the real feature module:
  node score_pursuit.mjs trace.json

Stream (contracts/README.md §3): `WS /sessions/{id}/pursuit?nonce=…`, one stream per session.
Binary frames: 8-byte little-endian header (uint32 frame index, uint32 server ms) + 256x256 1-bit
frame, rows top to bottom, 32 bytes per row, MSB = leftmost pixel, 1 = white (8,192 bytes).
After the last frame: one JSON text message {"type": "end", "frames", "path": [{index, x, y}]}
with the true path normalised 0–1, then close 1000. A close with 1008 means the server refused
(wrong nonce, finished session, second stream); the tool then exits with code 2. In live mode the solver only sees the frames; the
end message is used afterwards to measure its accuracy and to write a trace for score_pursuit.mjs.
"""

from __future__ import annotations

import argparse
import json
import math
import struct
import sys
import time
from urllib.parse import quote

import numpy as np

N = 256
R = 18  # shape radius in the generator (matches analysis/capture.html)


# --------------------------------------------------------------------------- generator


class NoiseStream:
    """Same scheme as analysis/capture.html: static background noise with ~2% flicker per frame,
    plus a disk whose noise texture moves with the shape along a smooth random path."""

    def __init__(self, seed: int, duration_ms: int = 10_000, fps: int = 30):
        self.rng = np.random.default_rng(seed)
        self.bg = self.rng.integers(0, 2, (N, N), dtype=np.uint8)
        self.tex = self.rng.integers(0, 2, (2 * R + 1, 2 * R + 1), dtype=np.uint8)
        yy, xx = np.mgrid[-R : R + 1, -R : R + 1]
        self.mask = (xx * xx + yy * yy) <= R * R
        self.duration_ms = duration_ms
        self.fps = fps
        # sum of three slow sinusoids per axis (same idea as synthetic.js makeTargetPath)
        self.comps = [
            [
                (N * (0.22 - k * 0.05) * (0.7 + self.rng.random() * 0.6), 0.1 + self.rng.random() * 0.4, self.rng.random() * 2 * math.pi)
                for k in range(3)
            ]
            for _ in range(2)
        ]

    def at(self, t_ms: float) -> tuple[float, float]:
        s = t_ms / 1000
        x = N / 2 + sum(a * math.sin(2 * math.pi * f * s + p) for a, f, p in self.comps[0])
        y = N / 2 + sum(a * math.sin(2 * math.pi * f * s + p) for a, f, p in self.comps[1])
        return x, y

    def frames(self):
        n = int(self.duration_ms / 1000 * self.fps)
        for i in range(n):
            t = i * 1000 / self.fps
            flip = self.rng.integers(0, N * N, 1300)
            self.bg.reshape(-1)[flip] ^= 1
            frame = self.bg.copy()
            x, y = self.at(t)
            cx, cy = int(round(x)), int(round(y))
            x0, y0 = cx - R, cy - R
            xs = slice(max(0, x0), min(N, cx + R + 1))
            ys = slice(max(0, y0), min(N, cy + R + 1))
            sub_tex = self.tex[ys.start - y0 : ys.stop - y0, xs.start - x0 : xs.stop - x0]
            sub_mask = self.mask[ys.start - y0 : ys.stop - y0, xs.start - x0 : xs.stop - x0]
            region = frame[ys, xs]
            region[sub_mask] = sub_tex[sub_mask]
            yield i, t, frame, (x, y)


# --------------------------------------------------------------------------- solver


def box_sum(img: np.ndarray, r: int) -> np.ndarray:
    """Sum over a (2r+1)^2 window at every pixel, via an integral image."""
    ii = np.pad(img.astype(np.int32), ((1, 0), (1, 0))).cumsum(0).cumsum(1)
    p = np.pad(ii, ((r, r + 1), (r, r + 1)), mode="edge")
    k = 2 * r + 1
    return p[k:, k:] - p[:-k, k:] - p[k:, :-k] + p[:-k, :-k]


class Solver:
    def __init__(self, radius: int = R):
        self.prev: np.ndarray | None = None
        self.radius = radius
        self.history: list[tuple[float, float]] = []

    def step(self, frame: np.ndarray) -> tuple[float, float] | None:
        if self.prev is None:
            self.prev = frame
            return None
        diff = frame ^ self.prev
        self.prev = frame
        density = box_sum(diff, self.radius)
        y, x = np.unravel_index(int(np.argmax(density)), density.shape)
        self.history.append((float(x), float(y)))
        recent = self.history[-3:]  # median of the last 3 estimates removes the odd outlier
        return float(np.median([p[0] for p in recent])), float(np.median([p[1] for p in recent]))


FRAME_BYTES = 8 + N * N // 8


def unpack_frame(payload: bytes) -> tuple[int, int, np.ndarray]:
    """Header + 1-bit frame (contracts §3). Raises ValueError on a message of the wrong size."""
    if len(payload) != FRAME_BYTES:
        raise ValueError(f"frame message is {len(payload)} bytes, expected {FRAME_BYTES}")
    index, server_ms = struct.unpack("<II", payload[:8])
    bits = np.unpackbits(np.frombuffer(payload[8 : 8 + N * N // 8], dtype=np.uint8))
    return index, server_ms, bits.reshape(N, N)


# --------------------------------------------------------------------------- cursor


def cursor_trace(estimates: list[tuple[float, float, float]], mode: str, seed: int = 1, scale: float = 1.0) -> list[dict]:
    """Turn (t, x, y) estimates into a 60 Hz pointer trace.
    exact:     cursor sits on the estimate (what a lazy attacker does).
    humanized: 200 ms delay + smooth wandering noise (what a careful attacker does).
    scale: size of one pixel in the estimates' unit (1 for pixels, 1/256 for normalised 0–1)."""
    rng = np.random.default_rng(seed)
    if not estimates:
        return []
    ts = np.array([e[0] for e in estimates])
    xs = np.array([e[1] for e in estimates])
    ys = np.array([e[2] for e in estimates])
    out = []
    nx = ny = 0.0
    t = ts[0]
    # round to whole frame pixels (1/256 in normalised units), like a pointer on a pixel grid
    px = (lambda v: round(v)) if scale == 1.0 else (lambda v: round(v / scale) * scale)
    while t <= ts[-1]:
        lag = 200.0 if mode == "humanized" else 0.0
        x = float(np.interp(t - lag, ts, xs))
        y = float(np.interp(t - lag, ts, ys))
        if mode == "humanized":
            a = math.exp(-16.7 / 250)
            s = 6 * scale * math.sqrt(1 - a * a)
            nx = a * nx + s * rng.normal()
            ny = a * ny + s * rng.normal()
            x, y = x + nx, y + ny
        out.append({"t": round(float(t), 1), "x": px(x), "y": px(y), "type": "mouse", "event": "move"})
        t += 1000 / 60
    return out


# --------------------------------------------------------------------------- modes


def selftest(seed: int, out: str | None, mode: str) -> None:
    stream = NoiseStream(seed)
    solver = Solver()
    errors, times, estimates, target = [], [], [], []
    for i, t, frame, (tx, ty) in stream.frames():
        target.append({"t": round(t, 1), "x": tx, "y": ty})
        t0 = time.perf_counter()
        est = solver.step(frame)
        times.append((time.perf_counter() - t0) * 1000)
        if est is None:
            continue
        estimates.append((t, est[0], est[1]))
        errors.append(math.hypot(est[0] - tx, est[1] - ty))
    err = np.array(errors)
    print(f"frames: {len(target)}  solved: {len(errors)}")
    print(f"position error: median {np.median(err):.1f} px, 95th pct {np.percentile(err, 95):.1f} px (shape radius {R} px)")
    print(f"within the shape: {np.mean(err <= R) * 100:.1f}% of frames")
    print(f"solve time per frame: median {np.median(times):.2f} ms (stream budget: 33 ms)")
    if out:
        trace = {"target": target, "pointer": cursor_trace(estimates, mode, seed), "attack": f"frame_diff+{mode}"}
        with open(out, "w") as f:
            json.dump(trace, f)
        print(f"wrote {out}  (score it: node score_pursuit.mjs {out})")


def with_nonce(url: str, nonce: str | None) -> str:
    if not nonce:
        return url
    if "nonce=" in url:
        print("warning: the URL already has a nonce; ignoring --nonce", file=sys.stderr)
        return url
    return url + ("&" if "?" in url else "?") + "nonce=" + quote(nonce, safe="")


async def live(url: str, nonce: str | None, out: str | None, mode: str) -> None:
    try:
        import websockets  # type: ignore
        from websockets.exceptions import ConnectionClosed, InvalidHandshake, InvalidURI  # type: ignore
    except ImportError:
        sys.exit("pip install websockets  (needed for --ws)")
    solver = Solver()
    received: dict[int, float] = {}            # frame index -> client receive time (ms)
    estimates: list[tuple[float, float, float]] = []
    end: dict | None = None
    t0 = time.perf_counter()
    try:
        async with websockets.connect(with_nonce(url, nonce), max_size=2**22) as ws:
            async for msg in ws:
                now = (time.perf_counter() - t0) * 1000
                if isinstance(msg, str):        # the end message (text), sent after the last frame
                    try:
                        data = json.loads(msg)
                    except ValueError:
                        print(f"ignoring a text message that is not JSON: {msg[:80]!r}", file=sys.stderr)
                        continue
                    if isinstance(data, dict) and data.get("type") == "end":
                        end = data
                    continue
                try:
                    index, server_ms, frame = unpack_frame(msg)
                except ValueError as e:
                    print(f"skipping a bad frame: {e}", file=sys.stderr)
                    continue
                received[index] = now
                est = solver.step(frame)
                if est:
                    # frame coordinates (0–255) -> normalised 0–1, like the contract's path
                    estimates.append((now, est[0] / N, est[1] / N))
                    print(json.dumps({"index": index, "server_ms": server_ms, "x": round(est[0] / N, 4), "y": round(est[1] / N, 4)}))
    except ConnectionClosed as e:
        code = e.rcvd.code if e.rcvd else None
        why = "refused: wrong nonce, unknown/expired/finished session, or a second stream" if code == 1008 else "closed"
        print(f"stream {why} (code {code})", file=sys.stderr)
    except InvalidURI as e:
        sys.exit(f"bad URL (use ws:// or wss://): {e}")
    except InvalidHandshake as e:
        sys.exit(f"the server did not open a WebSocket: {e}")
    except OSError as e:
        sys.exit(f"cannot connect: {e}")

    if end is None:
        # contracts §3: a dropped or refused stream counts as a skipped test; no retry by design
        print(f"no end message: {len(received)} frames received, nothing written", file=sys.stderr)
        sys.exit(2)
    path = [p for p in end.get("path", []) if p.get("index") in received]
    # Solver accuracy against the true path, both normalised 0–1 (frame = 1.0 wide).
    xs = np.array([p["x"] for p in path]); ys = np.array([p["y"] for p in path])
    tt = np.array([received[p["index"]] for p in path])
    if len(estimates) and len(path):
        et = np.array([e[0] for e in estimates])
        ex = np.interp(et, tt, xs); ey = np.interp(et, tt, ys)
        err = np.hypot(np.array([e[1] for e in estimates]) - ex, np.array([e[2] for e in estimates]) - ey) * N
        print(f"frames: {end.get('frames')}  received: {len(received)}  solved: {len(estimates)}", file=sys.stderr)
        print(f"position error: median {np.median(err):.1f} px, 95th pct {np.percentile(err, 95):.1f} px", file=sys.stderr)
    if out:
        # target as the contract tells the client to build it: one {t, x, y} per frame, t = received_t
        target = [{"t": round(received[p["index"]], 1), "x": p["x"], "y": p["y"]} for p in path]
        pointer = cursor_trace(estimates, mode, scale=1 / N)
        with open(out, "w") as f:
            json.dump({"target": target, "pointer": pointer, "attack": f"frame_diff+{mode} (live)"}, f)
        print(f"wrote {out}  (score it: node score_pursuit.mjs {out})", file=sys.stderr)


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--selftest", action="store_true")
    ap.add_argument("--seed", type=int, default=7)
    ap.add_argument("--out")
    ap.add_argument("--cursor", choices=["exact", "humanized"], default="exact")
    ap.add_argument("--ws", help="ws(s)://host/sessions/<id>/pursuit")
    ap.add_argument("--nonce", help="the session nonce (added as ?nonce=)")
    args = ap.parse_args()
    if args.ws:
        import asyncio

        asyncio.run(live(args.ws, args.nonce, args.out, args.cursor))
    elif args.selftest:
        selftest(args.seed, args.out, args.cursor)
    else:
        ap.print_help()


if __name__ == "__main__":
    main()
