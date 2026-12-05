"""Frame-differencing solver for the Motion-Noise Pursuit test (our own red team).

The shape is invisible in any single 1-bit noise frame, but its texture moves while the
background stays (almost) still. XOR-ing two consecutive frames lights up the moving shape;
a box filter + argmax gives its position. This shows why the pursuit test is scored on HOW
you follow the shape (lag, overshoot, corrections), not on finding it.

Usage
  python frame_diff.py --selftest                      # own generated frames, prints accuracy + speed
  python frame_diff.py --selftest --out trace.json     # also writes a pointer trace for pursuit.js
      --cursor exact|humanized                         # how the attacker's cursor follows the estimate
  python frame_diff.py --ws ws://localhost:8000/sessions/<id>/pursuit   # live stream (needs `websockets`)

Then score the trace with the real feature module:
  node score_pursuit.mjs trace.json

Frame format (contracts/README.md §3): 8-byte header (uint32 frame index, uint32 server ms,
little-endian assumed) + 256x256 1-bit frame packed MSB-first (8,192 bytes).
"""

from __future__ import annotations

import argparse
import json
import math
import struct
import sys
import time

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


def unpack_frame(payload: bytes) -> tuple[int, int, np.ndarray]:
    index, server_ms = struct.unpack("<II", payload[:8])
    bits = np.unpackbits(np.frombuffer(payload[8 : 8 + N * N // 8], dtype=np.uint8))
    return index, server_ms, bits.reshape(N, N)


# --------------------------------------------------------------------------- cursor


def cursor_trace(estimates: list[tuple[float, float, float]], mode: str, seed: int = 1) -> list[dict]:
    """Turn (t, x, y) estimates into a 60 Hz pointer trace.
    exact:     cursor sits on the estimate (what a lazy attacker does).
    humanized: 200 ms delay + smooth wandering noise (what a careful attacker does)."""
    rng = np.random.default_rng(seed)
    if not estimates:
        return []
    ts = np.array([e[0] for e in estimates])
    xs = np.array([e[1] for e in estimates])
    ys = np.array([e[2] for e in estimates])
    out = []
    nx = ny = 0.0
    t = ts[0]
    while t <= ts[-1]:
        lag = 200.0 if mode == "humanized" else 0.0
        x = float(np.interp(t - lag, ts, xs))
        y = float(np.interp(t - lag, ts, ys))
        if mode == "humanized":
            a = math.exp(-16.7 / 250)
            s = 6 * math.sqrt(1 - a * a)
            nx = a * nx + s * rng.normal()
            ny = a * ny + s * rng.normal()
            x, y = x + nx, y + ny
        out.append({"t": round(float(t), 1), "x": round(x), "y": round(y), "type": "mouse", "event": "move"})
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


async def live(url: str) -> None:
    try:
        import websockets  # type: ignore
    except ImportError:
        sys.exit("pip install websockets  (needed for --ws)")
    solver = Solver()
    async with websockets.connect(url) as ws:
        async for msg in ws:
            index, server_ms, frame = unpack_frame(msg)
            est = solver.step(frame)
            if est:
                print(json.dumps({"index": index, "server_ms": server_ms, "x": round(est[0], 1), "y": round(est[1], 1)}))


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--selftest", action="store_true")
    ap.add_argument("--seed", type=int, default=7)
    ap.add_argument("--out")
    ap.add_argument("--cursor", choices=["exact", "humanized"], default="exact")
    ap.add_argument("--ws")
    args = ap.parse_args()
    if args.ws:
        import asyncio

        asyncio.run(live(args.ws))
    elif args.selftest:
        selftest(args.seed, args.out, args.cursor)
    else:
        ap.print_help()


if __name__ == "__main__":
    main()
