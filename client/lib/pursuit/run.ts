// Motion-Noise Pursuit: drives one stream (contracts §3) without touching the DOM, so it can be tested in Node.

import type { PursuitSocket } from "@/lib/api/client";
import { decodeFrame, parseEnd, type DecodedFrame, type FrameRecord, type PathPoint } from "./stream";

export type PursuitHandlers = {
  /** A frame arrived during the test (already recorded). */
  onFrame(frame: DecodedFrame): void;
  /** The end message arrived: every frame record and the path. Fires at most once. */
  onEnd(result: { frames: FrameRecord[]; path: PathPoint[] }): void;
  /** The socket closed before the end message (1008 rejection, Wi-Fi drop…). Fires at most once. No retry. */
  onDrop(code: number): void;
};

/**
 * Wires a pursuit socket: records `{ index, server_ms, received_t }` per frame (received_t = `now()`),
 * ignores malformed messages, and reports the end or a drop exactly once. `stop()` closes the socket
 * and silences every handler (call it on unmount or skip).
 */
export function watchPursuit(sock: PursuitSocket, now: () => number, h: PursuitHandlers): { stop(): void } {
  const frames: FrameRecord[] = [];
  let over = false;

  sock.onmessage = (ev) => {
    if (over) return;
    if (typeof ev.data === "string") {
      const end = parseEnd(ev.data);
      if (!end) return;
      over = true;
      h.onEnd({ frames: frames.slice(), path: end.path });
      return;
    }
    const f = decodeFrame(ev.data);
    if (!f) return;
    frames.push({ index: f.index, server_ms: f.serverMs, received_t: now() });
    h.onFrame(f);
  };
  sock.onclose = (ev) => {
    if (over) return;
    over = true;
    h.onDrop(ev.code);
  };
  // An error is always followed by a close; the close decides.
  sock.onerror = () => {};

  return {
    stop() {
      over = true;
      sock.close(1000);
    },
  };
}
