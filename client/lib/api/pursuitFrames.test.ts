import { describe, expect, it } from "vitest";
import { BITMAP_BYTES, encodeFrame, MESSAGE_BYTES } from "./pursuitFrames";
import { mockPath } from "./mock";

describe("encodeFrame (contracts §3)", () => {
  it("writes a little-endian header and an 8,192-byte bitmap", () => {
    const buf = encodeFrame(258, 70000, () => false);
    expect(buf.byteLength).toBe(MESSAGE_BYTES);
    expect(BITMAP_BYTES).toBe(8192);
    const v = new DataView(buf);
    expect(v.getUint32(0, true)).toBe(258);
    expect(v.getUint32(4, true)).toBe(70000);
    expect(new Uint8Array(buf)[0]).toBe(2); // 258 = 0x0102, low byte first
  });
  it("MSB is the leftmost pixel, rows are 32 bytes", () => {
    const buf = encodeFrame(0, 0, (x, y) => (x === 0 && y === 0) || (x === 9 && y === 1));
    const bits = new Uint8Array(buf, 8);
    expect(bits[0]).toBe(0x80);
    expect(bits[32 + 1]).toBe(0x40); // row 1, byte 1 holds x = 8..15; x = 9 is the 2nd bit
    expect(bits.reduce((a, b) => a + b, 0)).toBe(0x80 + 0x40);
  });
});

describe("mockPath", () => {
  it("one entry per frame, indexed, inside the frame", () => {
    const p = mockPath(300, 1);
    expect(p).toHaveLength(300);
    expect(p.every((q, i) => q.index === i && q.x > 0 && q.x < 1 && q.y > 0 && q.y < 1)).toBe(true);
  });
});
