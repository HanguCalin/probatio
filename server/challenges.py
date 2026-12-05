"""Pursuit frame streamer: `WS /sessions/{id}/pursuit?nonce=…` (contracts/README.md §3, DECISIONS #23, #24).

Same stimulus as Tudor's capture page and attacks/frame_diff.py (the human data and the DECISIONS #26
weights come from it): static background noise with ~2% of pixels flickering per frame, plus a disk with
its own noise texture that moves along the path. A single frame is pure noise; only motion reveals the
shape. Frame differencing finds it easily, and that is accepted (DECISIONS #3): the test is scored on
HOW the user follows it.
The path comes from the session's seed, which never leaves the server; the client gets the path only in
the end message, after the last frame.
"""

import asyncio
import json
import math
import os
import random
import struct
from fastapi import APIRouter, HTTPException, WebSocket, WebSocketDisconnect
from starlette.concurrency import run_in_threadpool

from config import Settings
from sessions import find_session, is_expired, pursuit_seed
from store import SessionRecord, Store

router = APIRouter()

N = 256                      # frame side, pixels
FRAME_BYTES = N * N // 8     # 8,192: 32 bytes per row, MSB = leftmost pixel, 1 = white
FPS = 30
R = 18                       # disk radius, pixels (same as Tudor's capture page and frame_diff.py)
# ~2% of background pixels flip per frame (frame_diff.py flips 1,300 of 65,536 = 1.98%): an AND of 6
# random masks keeps 1/64 of the bits, an AND of 8 keeps 1/256; their union is ~1.95%. Microseconds,
# where flipping 1,300 pixels one by one cost ~1.3 ms per frame (too much on Render's free CPU).
FLICKER_MASKS = (6, 8)
MARGIN = R                   # the disk's centre stays R pixels from the edge: the disk touches it, never crosses it
_ALL = (1 << (N * N)) - 1

# The frame is one 65,536-bit integer, written big-endian: pixel (x, y) is bit N*N-1 - (y*N + x).
# Moving content by (dx, dy) pixels is then a right shift by dy*N + dx.


def _disk_at_origin() -> int:
    """Disk mask centred on pixel (R, R)."""
    m = 0
    for y in range(2 * R + 1):
        for x in range(2 * R + 1):
            if (x - R) ** 2 + (y - R) ** 2 <= R * R:
                m |= 1 << (N * N - 1 - (y * N + x))
    return m


_DISK0 = _disk_at_origin()


def _place(at_origin: int, cx: int, cy: int) -> int:
    """Move a pattern drawn around pixel (R, R) to be centred on (cx, cy). The centre never goes above or
    left of (R, R) (MARGIN = R), and never closer than R to the right edge, so this is always a right shift
    and the disk never wraps across rows."""
    return at_origin >> ((cy - R) * N + (cx - R))


def disk_mask(cx: int, cy: int) -> int:
    return _place(_DISK0, cx, cy)


def _random_bits() -> int:
    return int.from_bytes(os.urandom(FRAME_BYTES), "big")


def flicker_mask() -> int:
    out = 0
    for k in FLICKER_MASKS:
        m = _ALL
        for _ in range(k):
            m &= _random_bits()
        out |= m
    return out


class PursuitPath:
    """Smooth random path from the session's seed: per axis, a sum of three slow sinusoids with the same
    amplitudes and speeds as frame_diff.NoiseStream / capture.html (the stimulus of the calibration data).
    Not scaled. One difference: there the disk can slide partly off-canvas; here, on ~9% of frames, it
    waits at the edge on one axis instead (the end message reports where it really was)."""

    def __init__(self, seed: int) -> None:
        rng = random.Random(seed)
        self.axes = [[(N * (0.22 - k * 0.05) * (0.7 + rng.random() * 0.6), 0.1 + rng.random() * 0.4,
                       rng.random() * 2 * math.pi) for k in range(3)] for _ in range(2)]

    def pixel(self, t_ms: float) -> tuple[int, int]:
        """The disk's centre pixel at time t (integer, always inside [MARGIN, N-1-MARGIN])."""
        s = t_ms / 1000
        x, y = (N / 2 + sum(a * math.sin(2 * math.pi * f * s + p) for a, f, p in comps) for comps in self.axes)
        lo, hi = MARGIN, N - 1 - MARGIN
        return min(hi, max(lo, round(x))), min(hi, max(lo, round(y)))


def render_frames(seed: int, n_frames: int):
    """Yield (index, frame bytes, (cx, cy)) for each frame. The path comes from the seed; the noise
    (background, flicker, disk texture) is fresh randomness, so it can't be predicted from the seed."""
    path = PursuitPath(seed)
    background = _random_bits()
    texture = _random_bits() & _DISK0                     # noise inside the disk, drawn around (R, R)
    for i in range(n_frames):
        cx, cy = path.pixel(i * 1000 / FPS)
        background ^= flicker_mask()
        frame = (background & ~disk_mask(cx, cy) & _ALL) | _place(texture, cx, cy)
        yield i, frame.to_bytes(FRAME_BYTES, "big"), (cx, cy)


def normalised(c: tuple[int, int]) -> tuple[float, float]:
    """Pixel centre → 0–1 within the frame, origin top-left."""
    return round((c[0] + 0.5) / N, 4), round((c[1] + 0.5) / N, 4)


# --------------------------------------------------------------------------- WebSocket


async def _sleep_until(deadline: float) -> None:
    delay = deadline - asyncio.get_running_loop().time()
    if delay > 0:
        await asyncio.sleep(delay)


def _claim(store: Store, cfg: Settings, session_id: str, nonce: str) -> SessionRecord | None:
    """The session, if this connection may stream it (its one stream is then claimed); otherwise None."""
    try:
        rec = find_session(store, session_id, nonce)          # unknown session (404) or wrong nonce (403)
    except HTTPException:
        return None
    if is_expired(rec, cfg) or rec.finished_at is not None or pursuit_seed(rec) is None:
        return None
    return rec if store.claim_pursuit(rec.id) else None       # second connection, or result already posted


@router.websocket("/sessions/{session_id}/pursuit")
async def pursuit_stream(websocket: WebSocket, session_id: str, nonce: str = "") -> None:
    # Accept first, then refuse with 1008 and no frames (contracts §3), so the client sees one clear signal.
    await websocket.accept()
    store, cfg = websocket.app.state.store, websocket.app.state.settings
    rec = await run_in_threadpool(_claim, store, cfg, session_id, nonce)
    if rec is None:
        await websocket.close(code=1008)
        return
    seed = pursuit_seed(rec)
    assert seed is not None
    duration_ms = next(s["params"]["duration_ms"] for s in rec.plan if s["test"] == "pursuit")
    n_frames = max(1, round(duration_ms * FPS / 1000))
    loop = asyncio.get_running_loop()
    start = loop.time()
    path: list[dict[str, float]] = []
    try:
        for i, frame, centre in render_frames(seed, n_frames):
            await _sleep_until(start + i / FPS)
            server_ms = int((loop.time() - start) * 1000)
            await websocket.send_bytes(struct.pack("<II", i, server_ms) + frame)
            x, y = normalised(centre)
            path.append({"index": i, "x": x, "y": y})
        # The path only after the last frame (DECISIONS #24).
        await websocket.send_text(json.dumps({"type": "end", "frames": n_frames, "path": path}))
        await websocket.close(code=1000)
    except (WebSocketDisconnect, OSError, RuntimeError):
        # The client left mid-stream: pursuit counts as skipped; no retry, by design (contracts §3).
        return
