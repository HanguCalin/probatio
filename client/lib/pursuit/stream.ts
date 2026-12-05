// Motion-Noise Pursuit: pure helpers for the stream (contracts §3). No DOM, no network.

import { BITMAP_BYTES, FRAME_SIZE, HEADER_BYTES, MESSAGE_BYTES } from "@/lib/api/pursuitFrames";

/** One decoded binary frame. `bits` is a view on the message's bitmap (8,192 bytes, MSB = leftmost). */
export type DecodedFrame = { index: number; serverMs: number; bits: Uint8Array };
/** What the client records per frame: contracts §3. `received_t` is ms since the test started. */
export type FrameRecord = { index: number; server_ms: number; received_t: number };
export type PathPoint = { index: number; x: number; y: number };
export type EndMessage = { type: "end"; frames: number; path: PathPoint[] };
/** pursuit.js input samples (all on the test clock, positions normalised 0–1 within pursuit-area). */
export type TargetSample = { t: number; x: number; y: number };
export type PointerSample = { t: number; x: number; y: number; type: string; event: "down" | "move" | "up" };

/** A binary frame message, or null if it is not exactly one well-formed frame. */
export function decodeFrame(data: unknown): DecodedFrame | null {
  // toString check, not instanceof: survives ArrayBuffers from another realm (test environments).
  if (Object.prototype.toString.call(data) !== "[object ArrayBuffer]") return null;
  if ((data as ArrayBuffer).byteLength !== MESSAGE_BYTES) return null;
  const buf = data as ArrayBuffer;
  const view = new DataView(buf);
  return {
    index: view.getUint32(0, true),
    serverMs: view.getUint32(4, true),
    bits: new Uint8Array(buf, HEADER_BYTES, BITMAP_BYTES),
  };
}

/** The end text message, or null if it is anything else (bad JSON, wrong type, malformed path). */
export function parseEnd(data: unknown): EndMessage | null {
  if (typeof data !== "string") return null;
  let msg: unknown;
  try {
    msg = JSON.parse(data);
  } catch {
    return null;
  }
  if (!msg || typeof msg !== "object") return null;
  const m = msg as Record<string, unknown>;
  if (m.type !== "end" || !Array.isArray(m.path)) return null;
  const path: PathPoint[] = [];
  for (const p of m.path as unknown[]) {
    if (!p || typeof p !== "object") continue;
    const { index, x, y } = p as Record<string, unknown>;
    if (Number.isInteger(index) && isFiniteNumber(x) && isFiniteNumber(y)) path.push({ index: index as number, x, y });
  }
  const frames = isFiniteNumber(m.frames) ? m.frames : path.length;
  return { type: "end", frames, path };
}

const isFiniteNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

export type Rgb = readonly [number, number, number];

/** Writes a 1-bit frame into RGBA pixels (FRAME_SIZE² × 4 bytes): bit 1 → `on`, bit 0 → `off`, alpha 255. */
export function paintFrame(bits: Uint8Array, pixels: Uint8ClampedArray, on: Rgb, off: Rgb): void {
  for (let i = 0; i < FRAME_SIZE * FRAME_SIZE; i++) {
    const c = bits[i >> 3] & (0x80 >> (i & 7)) ? on : off;
    const o = i * 4;
    pixels[o] = c[0];
    pixels[o + 1] = c[1];
    pixels[o + 2] = c[2];
    pixels[o + 3] = 255;
  }
}

/**
 * pursuit.js `target`: one `{ t, x, y }` per path entry whose frame was received, with t = that frame's
 * received_t (matched by index, never by position). Frames the client never got are left out. Sorted by t.
 */
export function buildTarget(frames: readonly FrameRecord[], path: readonly PathPoint[]): TargetSample[] {
  const receivedAt = new Map<number, number>();
  for (const f of frames) if (!receivedAt.has(f.index)) receivedAt.set(f.index, f.received_t);
  const out: TargetSample[] = [];
  for (const p of path) {
    const t = receivedAt.get(p.index);
    if (t !== undefined) out.push({ t, x: p.x, y: p.y });
  }
  return out.sort((a, b) => a.t - b.t);
}

/** A client position as 0–1 within a box (origin top-left). Not clamped: a finger past the edge stays honest. */
export function normalisePointer(
  clientX: number,
  clientY: number,
  rect: { left: number; top: number; width: number; height: number },
): { x: number; y: number } | null {
  if (!(rect.width > 0) || !(rect.height > 0)) return null;
  return { x: (clientX - rect.left) / rect.width, y: (clientY - rect.top) / rect.height };
}
