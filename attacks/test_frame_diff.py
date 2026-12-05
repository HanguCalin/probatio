"""Checks for frame_diff.py. Run: .venv/bin/python test_frame_diff.py   (pytest also collects it)."""

import struct

import numpy as np

from frame_diff import FRAME_BYTES, N, NoiseStream, Solver, unpack_frame, with_nonce


def pack(index: int, server_ms: int, frame: np.ndarray) -> bytes:
    """A frame as contracts §3 describes it: little-endian header, MSB-first rows, 1 = white."""
    return struct.pack("<II", index, server_ms) + np.packbits(frame.reshape(-1)).tobytes()


def test_unpack_round_trip_and_bit_order() -> None:
    frame = np.zeros((N, N), dtype=np.uint8)
    frame[0, 0] = 1    # top-left pixel -> first byte's most significant bit
    frame[1, 255] = 1  # end of the second row -> last bit of byte 63
    payload = pack(7, 1234, frame)
    assert len(payload) == FRAME_BYTES == 8 + 8192
    assert payload[8] == 0b1000_0000 and payload[8 + 63] == 0b0000_0001
    index, server_ms, back = unpack_frame(payload)
    assert (index, server_ms) == (7, 1234)
    assert np.array_equal(back, frame)


def test_unpack_rejects_wrong_size() -> None:
    try:
        unpack_frame(b"\x00" * 100)
    except ValueError:
        return
    raise AssertionError("a short message must raise ValueError")


def test_solver_finds_the_shape() -> None:
    stream = NoiseStream(seed=3, duration_ms=2000)
    solver = Solver()
    errors = []
    for _, _, frame, (x, y) in stream.frames():
        est = solver.step(frame)
        if est:
            errors.append(np.hypot(est[0] - x, est[1] - y))
    assert np.median(errors) < 18  # inside the shape's radius


def test_with_nonce() -> None:
    assert with_nonce("ws://h/sessions/a/pursuit", "a b&c") == "ws://h/sessions/a/pursuit?nonce=a%20b%26c"
    assert with_nonce("ws://h/p?x=1", "n") == "ws://h/p?x=1&nonce=n"
    assert with_nonce("ws://h/p?nonce=k", "other") == "ws://h/p?nonce=k"
    assert with_nonce("ws://h/p", None) == "ws://h/p"


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_"):
            fn()
            print("ok ", name)
