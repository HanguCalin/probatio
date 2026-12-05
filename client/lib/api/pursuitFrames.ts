// Pursuit stream wire format (contracts §3), shared by the dev mock (encode) and its tests.

export const FRAME_SIZE = 256;
export const HEADER_BYTES = 8;
export const BITMAP_BYTES = (FRAME_SIZE * FRAME_SIZE) / 8; // 8,192
export const MESSAGE_BYTES = HEADER_BYTES + BITMAP_BYTES;

/**
 * One binary frame message: 8-byte little-endian header (uint32 index, uint32 server ms), then the
 * 256×256 1-bit bitmap, rows top to bottom, 32 bytes per row, MSB = leftmost pixel, 1 = white.
 * `white(x, y)` decides each pixel.
 */
export function encodeFrame(index: number, serverMs: number, white: (x: number, y: number) => boolean): ArrayBuffer {
  const buf = new ArrayBuffer(MESSAGE_BYTES);
  const view = new DataView(buf);
  view.setUint32(0, index, true);
  view.setUint32(4, serverMs, true);
  const bits = new Uint8Array(buf, HEADER_BYTES);
  for (let y = 0; y < FRAME_SIZE; y++) {
    for (let x = 0; x < FRAME_SIZE; x++) {
      if (white(x, y)) bits[y * 32 + (x >> 3)] |= 0x80 >> (x & 7);
    }
  }
  return buf;
}
