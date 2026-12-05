"use client";

import { useEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { Pictogram } from "@/components/play/Pictogram";
import { openPursuit } from "@/lib/api/client";
import { FRAME_SIZE } from "@/lib/api/pursuitFrames";
import { pursuitFeatures } from "@/lib/pursuit/features";
import { watchPursuit } from "@/lib/pursuit/run";
import { normalisePointer, paintFrame, type PointerSample, type Rgb } from "@/lib/pursuit/stream";
import { SkipButton } from "../SkipButton";
import type { TestProps } from "../types";

// Frame tones from DESIGN.md: 1 = panel white, 0 = graphite. Reduced motion gets a lower-contrast
// pair (hairline grey on muted) so the moving texture is gentler but still clearly visible.
const TONES: Record<"normal" | "gentle", { on: Rgb; off: Rgb; offCss: string }> = {
  normal: { on: [255, 255, 255], off: [42, 45, 49], offCss: "#2a2d31" },
  gentle: { on: [169, 170, 166], off: [74, 77, 82], offCss: "#4a4d52" },
};
/** How long a "skipped" line stays on screen before the next gate. */
const NOTICE_MS = 2500;
/** If neither the end message nor a close arrives this long after the planned duration, give up. */
const STALL_GRACE_MS = 8000;
const DROPPED = "The stream stopped, so this test is skipped.";
const NO_TRACE = "We couldn't see you follow the shape, so this test is skipped.";

type Phase = "intro" | "running" | "notice";

/**
 * Motion-Noise Pursuit (contracts §3, PROJECT_PLAN §5): the server streams 1-bit noise frames in which a
 * shape is visible only through its motion; the user follows it with a finger or the mouse. After the
 * last frame the server sends the path; we line it up with our own frame arrival times and compute
 * the features on the device. A stream that drops before the end is a skip, never a retry.
 */
export default function PursuitTest({ params, session, reducedMotion, onComplete, onSkip }: TestProps<"pursuit">) {
  const durationMs = params.duration_ms > 0 ? params.duration_ms : 10000;
  const tones = TONES[reducedMotion ? "gentle" : "normal"];

  const [phase, setPhase] = useState<Phase>("intro");
  const [notice, setNotice] = useState("");
  const [secondsLeft, setSecondsLeft] = useState(Math.ceil(durationMs / 1000));

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const areaRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const startRef = useRef(0);
  const recordingRef = useRef(false);
  const pointerRef = useRef<PointerSample[]>([]);
  const runRef = useRef<{ stop(): void } | null>(null);
  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const finishedRef = useRef(false);
  // The latest callbacks, so socket handlers never call a stale onComplete / onSkip.
  const propsRef = useRef({ onComplete, onSkip });
  useEffect(() => {
    propsRef.current = { onComplete, onSkip };
  });

  /** Stops the socket, the recording and every timer. Safe to call repeatedly. */
  const stopAll = () => {
    recordingRef.current = false;
    runRef.current?.stop();
    timersRef.current.forEach(clearTimeout);
    timersRef.current = [];
  };

  // Close the socket and clear timers on unmount.
  useEffect(() => {
    const timers = timersRef;
    const run = runRef;
    const recording = recordingRef;
    return () => {
      recording.current = false;
      run.current?.stop();
      timers.current.forEach(clearTimeout);
    };
  }, []);

  const skip = () => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    stopAll();
    propsRef.current.onSkip();
  };

  /** Explain the skip in one line, then move on (the skip button still works meanwhile). */
  const skipWithNotice = (text: string) => {
    stopAll();
    setNotice(text);
    setPhase("notice");
    timersRef.current.push(setTimeout(skip, NOTICE_MS));
  };

  const start = () => {
    if (runRef.current || finishedRef.current) return; // one stream per session: never a second socket
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d") ?? null;
    const image = ctx?.createImageData(FRAME_SIZE, FRAME_SIZE) ?? null;
    const t0 = performance.now();
    const now = () => performance.now() - t0;
    startRef.current = t0;
    pointerRef.current = [];
    recordingRef.current = true;
    setPhase("running");
    areaRef.current?.scrollIntoView?.({ block: "nearest", behavior: reducedMotion ? "auto" : "smooth" });

    // Armed first, so even a socket that never opens ends in a skip.
    timersRef.current.push(setTimeout(() => skipWithNotice(DROPPED), durationMs + STALL_GRACE_MS));
    let socket: ReturnType<typeof openPursuit>;
    try {
      socket = openPursuit(session, durationMs);
    } catch {
      // e.g. a bad WS URL makes `new WebSocket` throw synchronously: same as a dropped stream.
      runRef.current = { stop() {} };
      return skipWithNotice(DROPPED);
    }
    let shownSeconds = Math.ceil(durationMs / 1000);
    runRef.current = watchPursuit(socket, now, {
      onFrame(f) {
        if (ctx && image) {
          paintFrame(f.bits, image.data, tones.on, tones.off);
          ctx.putImageData(image, 0, 0);
        }
        if (barRef.current) barRef.current.style.transform = `scaleX(${Math.min(1, f.serverMs / durationMs)})`;
        const s = Math.max(0, Math.ceil((durationMs - f.serverMs) / 1000));
        if (s !== shownSeconds) {
          shownSeconds = s;
          setSecondsLeft(s);
        }
      },
      onEnd({ frames, path }) {
        const clientDurationMs = Math.round(now());
        const pointer = pointerRef.current.slice();
        stopAll();
        const features = pursuitFeatures(frames, path, pointer);
        if (!features) return skipWithNotice(NO_TRACE);
        finishedRef.current = true;
        propsRef.current.onComplete({ features, client_duration_ms: clientDurationMs });
      },
      onDrop: () => skipWithNotice(DROPPED),
    });
  };

  const record = (e: ReactPointerEvent<HTMLCanvasElement>, event: PointerSample["event"]) => {
    if (!recordingRef.current) return;
    const p = normalisePointer(e.clientX, e.clientY, e.currentTarget.getBoundingClientRect());
    if (!p) return;
    pointerRef.current.push({ t: performance.now() - startRef.current, x: p.x, y: p.y, type: e.pointerType || "mouse", event });
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-start gap-3 border-2 border-graphite bg-panel px-4 py-3 text-[15px] leading-snug">
        <Pictogram name="pursuit" size={22} className="shrink-0" />
        <p>
          Put your finger (or pointer) on the moving shape and keep following it for about{" "}
          {Math.round(durationMs / 1000)} seconds.
        </p>
      </div>

      {phase === "intro" ? (
        <button
          type="button"
          data-testid="start-btn"
          onClick={start}
          className="on-graphite flex min-h-16 w-full items-center justify-between gap-4 rounded-[10px] bg-graphite px-6 py-3 text-left text-[21px] leading-tight font-extrabold text-panel transition-colors duration-150 hover:bg-graphite-hover active:translate-y-px"
        >
          <span>Start</span>
          <Pictogram name="arrow" size={28} className="shrink-0 text-sign" />
        </button>
      ) : (
        <div className="flex min-h-16 flex-col justify-center gap-2">
          {phase === "notice" ? (
            <p role="status" className="text-[17px] leading-snug font-semibold">
              {notice}
            </p>
          ) : (
            <>
              <p className="text-[15px] font-semibold tabular-nums">
                {secondsLeft} {secondsLeft === 1 ? "second" : "seconds"} left
              </p>
              <div className="h-2 w-full bg-panel" aria-hidden="true">
                {/* Inline transform (not a scale-* class): Tailwind 4's scale utilities set `scale`, which would stack. */}
                <div ref={barRef} className="h-full w-full origin-left bg-graphite" style={{ transform: "scaleX(0)" }} />
              </div>
            </>
          )}
        </div>
      )}

      {/* scroll-mb clears the pinned action bar on phones when Start scrolls the area into view. */}
      <div ref={areaRef} className="mx-auto w-full max-w-[min(70vh,560px)] scroll-mb-16 border-2 border-graphite lg:scroll-mb-4">
        <canvas
          ref={canvasRef}
          data-testid="pursuit-area"
          width={FRAME_SIZE}
          height={FRAME_SIZE}
          role="img"
          aria-label="Moving noise with a shape inside it that you only see while it moves"
          className="block aspect-square w-full touch-none select-none"
          style={{ imageRendering: "pixelated", backgroundColor: tones.offCss }}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture?.(e.pointerId);
            record(e, "down");
          }}
          onPointerMove={(e) => record(e, "move")}
          onPointerUp={(e) => record(e, "up")}
          onPointerCancel={(e) => record(e, "up")}
          onContextMenu={(e) => e.preventDefault()}
        />
      </div>

      <SkipButton onSkip={skip} />
    </div>
  );
}
