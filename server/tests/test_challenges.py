"""Pursuit frame streamer (contracts/README.md §3)."""

import json
import struct
import time
import uuid
from datetime import timedelta

import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

import challenges
from challenges import FPS, FRAME_BYTES, MARGIN, N, R, PursuitPath, disk_mask, flicker_mask, render_frames
from main import create_app
from sessions import pursuit_seed
from tests.conftest import make_settings
from tests.examples import HUMAN
from tests.test_api import new_session


@pytest.fixture
def fast(monkeypatch):
    """No real-time pacing: a 10 s stream runs in a fraction of a second."""
    async def no_wait(_deadline: float) -> None:
        return None
    monkeypatch.setattr(challenges, "_sleep_until", no_wait)


def url(s, nonce=None):
    return f"/sessions/{s['session_id']}/pursuit?nonce={nonce if nonce is not None else s['nonce']}"


def pixel(frame: bytes, x: int, y: int) -> int:
    return (frame[(y * N + x) // 8] >> (7 - x % 8)) & 1


def read_stream(ws):
    """All binary frames, then the end message; asserts the server closes with 1000."""
    frames = []
    while True:
        msg = ws.receive()
        if msg.get("bytes") is not None:
            frames.append(msg["bytes"])
            continue
        end = json.loads(msg["text"])
        with pytest.raises(WebSocketDisconnect) as closed:
            ws.receive_bytes()
        assert closed.value.code == 1000
        return frames, end


def refused(client, path) -> bool:
    """True if the server accepted, sent no frame and closed with 1008."""
    with client.websocket_connect(path) as ws:
        with pytest.raises(WebSocketDisconnect) as closed:
            ws.receive_bytes()
        return closed.value.code == 1008


def centre(p) -> tuple[int, int]:
    return round(p["x"] * N - 0.5), round(p["y"] * N - 0.5)


# --- the stream -------------------------------------------------------------------

def test_full_stream_matches_the_contract(client, store, fast):
    s = new_session(client)
    with client.websocket_connect(url(s)) as ws:
        frames, end = read_stream(ws)

    n = 10_000 * FPS // 1000
    assert len(frames) == n == end["frames"] and end["type"] == "end"
    headers = [struct.unpack("<II", f[:8]) for f in frames]
    assert [i for i, _ in headers] == list(range(n))
    ms = [t for _, t in headers]
    assert ms == sorted(ms)
    assert all(len(f) == 8 + FRAME_BYTES for f in frames)

    # path: one entry per frame, 0-1, deterministic from the session's server-side seed
    assert [p["index"] for p in end["path"]] == list(range(n))
    assert all(0 < p["x"] < 1 and 0 < p["y"] < 1 for p in end["path"])
    seed = pursuit_seed(store.get_session(s["session_id"]))
    expected = PursuitPath(seed)
    assert all(centre(p) == expected.pixel(p["index"] * 1000 / FPS) for p in end["path"])


def test_one_frame_is_noise_the_disk_moves_and_the_background_stays(client, fast):
    s = new_session(client)
    with client.websocket_connect(url(s)) as ws:
        frames, end = read_stream(ws)
    bodies = [f[8:] for f in frames]
    white = sum(bin(b).count("1") for b in bodies[100]) / (N * N)
    assert 0.47 < white < 0.53                                    # a single frame: ~50% white, no shape

    inside = inside_same = 0
    for i in range(1, len(bodies)):
        (cx, cy), (px, py) = centre(end["path"][i]), centre(end["path"][i - 1])
        dx, dy = cx - px, cy - py
        for y in range(0, N, 4):
            for x in range(0, N, 4):
                same = pixel(bodies[i], x, y) == pixel(bodies[i - 1], x - dx, y - dy) \
                    if 0 <= x - dx < N and 0 <= y - dy < N else None
                if same is not None and (x - cx) ** 2 + (y - cy) ** 2 <= R * R:
                    inside, inside_same = inside + 1, inside_same + same
    assert inside_same == inside                                  # the shape's texture moves with it

    # The background stays put, apart from ~2% flicker per frame.
    still = total = 0
    for i in range(1, len(bodies)):
        (cx, cy), (px, py) = centre(end["path"][i]), centre(end["path"][i - 1])
        for y in range(0, N, 4):
            for x in range(0, N, 4):
                if min((x - cx) ** 2 + (y - cy) ** 2, (x - px) ** 2 + (y - py) ** 2) > (R + 1) ** 2:
                    total, still = total + 1, still + (pixel(bodies[i], x, y) == pixel(bodies[i - 1], x, y))
    assert 0.97 < still / total < 0.99


def test_bit_order_msb_is_the_leftmost_pixel():
    frame = disk_mask(100, 50).to_bytes(FRAME_BYTES, "big")
    assert pixel(frame, 100, 50) == 1                             # centre
    assert pixel(frame, 100 + R, 50) == 1 and pixel(frame, 100 + R + 1, 50) == 0
    assert pixel(frame, 100, 50 - R) == 1 and pixel(frame, 100, 50 - R - 1) == 0
    assert sum(bin(b).count("1") for b in frame) == bin(disk_mask(100, 50)).count("1")


def test_path_stays_inside_the_frame():
    for seed in range(1, 200):
        path = PursuitPath(seed)
        for i in range(0, 300, 5):
            x, y = path.pixel(i * 1000 / FPS)
            assert R <= x <= N - 1 - R and R <= y <= N - 1 - R    # touches the edge, never crosses it


def test_render_is_deterministic_in_path_but_not_in_noise():
    a = list(render_frames(7, 5))
    b = list(render_frames(7, 5))
    assert [c for *_, c in a] == [c for *_, c in b]
    assert a[0][1] != b[0][1]                                     # noise is fresh randomness, not from the seed


def test_real_time_pacing(client, store):
    s = new_session(client)
    short(store, s, 300)
    with client.websocket_connect(url(s)) as ws:
        frames, end = read_stream(ws)
    assert end["frames"] == len(frames) == 9
    ms = [struct.unpack("<II", f[:8])[1] for f in frames]
    assert ms[0] < 100 and 230 <= ms[-1] <= 800                   # frame 8 is due at 267 ms, never earlier


# --- refusals: accept, then close 1008 with no frames ----------------------------

def test_refusals(client, store, fast):
    s = new_session(client)
    assert refused(client, url(s, nonce="wrong"))
    assert refused(client, f"/sessions/{s['session_id']}/pursuit")                       # no nonce
    assert refused(client, f"/sessions/{uuid.uuid4()}/pursuit?nonce=x")
    assert refused(client, "/sessions/not-a-uuid/pursuit?nonce=x")

    expired = new_session(client)
    store._sessions[expired["session_id"]].created_at -= timedelta(hours=1)
    assert refused(client, url(expired))

    finished = new_session(client)
    client.post(f"/sessions/{finished['session_id']}/finish", json={"nonce": finished["nonce"]})
    assert refused(client, url(finished))

    posted = new_session(client)
    client.post(f"/sessions/{posted['session_id']}/results", json={
        "nonce": posted["nonce"], "test": "pursuit", "features": HUMAN["pursuit"], "client_duration_ms": 1})
    assert refused(client, url(posted))

    no_pursuit = new_session(client)
    rec = store._sessions[no_pursuit["session_id"]]
    rec.plan = [step for step in rec.plan if step["test"] != "pursuit"]
    assert refused(client, url(no_pursuit))

    # None of the refusals used up the stream of the valid session: it still streams once.
    with client.websocket_connect(url(s)) as ws:
        frames, _ = read_stream(ws)
    assert frames
    assert refused(client, url(s))                                # ... and only once


def test_second_connection_while_streaming(client, fast):
    s = new_session(client)
    with client.websocket_connect(url(s)) as first:
        first.receive_bytes()
        assert refused(client, url(s))
        frames, end = read_stream(first)                          # the first stream is unaffected
    assert len(frames) + 1 == end["frames"]


def test_client_leaving_mid_stream(client, store, fast):
    s = new_session(client)
    with client.websocket_connect(url(s)) as ws:
        for _ in range(5):
            ws.receive_bytes()
    assert refused(client, url(s))                                # no retry, by design
    assert store.get_session(s["session_id"]).pursuit_started_at is not None
    assert client.get("/health").json() == {"ok": True}           # the server is fine


def short(store, s, duration_ms):
    rec = store._sessions[s["session_id"]]
    rec.plan = [{**st, "params": {**st["params"], "duration_ms": duration_ms}} if st["test"] == "pursuit" else st
                for st in rec.plan]


def test_stream_does_not_block_other_requests(store):
    """Frames are paced with asyncio.sleep, so HTTP requests are served while a stream runs."""
    with TestClient(create_app(make_settings(), store)) as c:
        s = new_session(c)
        with c.websocket_connect(url(s)) as ws:             # a real-time 10 s stream
            ws.receive_bytes()
            t0 = time.perf_counter()
            assert c.get("/health").json() == {"ok": True}
            assert c.get(f"/sessions/{s['session_id']}", params={"nonce": s["nonce"]}).json() == {"status": "open"}
            assert time.perf_counter() - t0 < 3               # not after the 10 s stream (a blocking sleep would wait)


def test_concurrent_streams_keep_their_pace(client, store):
    sessions = [new_session(client) for _ in range(3)]
    for s in sessions:
        short(store, s, 1000)                             # 30 frames each, paced in real time
    socks = [client.websocket_connect(url(s)) for s in sessions]
    conns = [w.__enter__() for w in socks]
    try:
        stamps = {i: [] for i in range(3)}
        for _ in range(30):
            for i, ws in enumerate(conns):
                stamps[i].append(struct.unpack("<II", ws.receive_bytes()[:8])[1])
        for i in range(3):
            assert stamps[i][-1] < 2000                   # frame 29 is due at 967 ms
            assert max(b - a for a, b in zip(stamps[i], stamps[i][1:])) < 300
    finally:
        for w in socks:
            w.__exit__(None, None, None)


def test_flicker_is_about_two_percent_and_cheap():
    t0 = time.perf_counter()
    counts = [bin(flicker_mask()).count("1") / (N * N) for _ in range(50)]
    assert (time.perf_counter() - t0) / 50 < 0.005          # ~0.1 ms locally; the old per-pixel flicker cost 1.3 ms
    assert 0.017 < sum(counts) / len(counts) < 0.022


def test_disk_is_drawn_at_the_reported_centre(client, fast):
    s = new_session(client)
    with client.websocket_connect(url(s)) as ws:
        frames, end = read_stream(ws)
    # Between two frames the background barely changes (~2%), but the disk area changes where it moved:
    # the changed pixels sit around the reported old and new centres.
    for i in (50, 150, 250):
        a, b = frames[i - 1][8:], frames[i][8:]
        (cx, cy), (px, py) = centre(end["path"][i]), centre(end["path"][i - 1])
        if (cx, cy) == (px, py):
            continue
        near = far = 0
        for y in range(N):
            for x in range(N):
                if pixel(a, x, y) != pixel(b, x, y):
                    d = min((x - cx) ** 2 + (y - cy) ** 2, (x - px) ** 2 + (y - py) ** 2)
                    near, far = (near + 1, far) if d <= (R + 1) ** 2 else (near, far + 1)
        disk_changes_expected = 0.3 * 3.14 * R * R              # at least a third of a disk changes when it moves
        assert near > disk_changes_expected and far < 0.03 * N * N


def test_path_has_the_calibration_stimulus_amplitude():
    # Ranges of frame_diff.NoiseStream / capture.html: amplitude N*(0.22-0.05k)*[0.7, 1.3], 0.1-0.5 Hz.
    clamped = total = 0
    for seed in range(1, 300):
        path = PursuitPath(seed)
        for axis in path.axes:
            for k, (a, f, _) in enumerate(axis):
                base = N * (0.22 - k * 0.05)
                assert 0.7 * base <= a <= 1.3 * base and 0.1 <= f <= 0.5
        for i in range(0, 300, 3):
            x, y = path.pixel(i * 1000 / FPS)
            total += 1
            clamped += x in (MARGIN, N - 1 - MARGIN) or y in (MARGIN, N - 1 - MARGIN)
    assert clamped / total < 0.12                         # ~9%: where frame_diff's disk slides off-canvas
