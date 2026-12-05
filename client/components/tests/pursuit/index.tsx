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
/** Inactivity timeout: no frame (or end) for this long after the last one → treated as a dropped stream. */
const FRAME_GAP_MS = 4000;
/** Before the first frame, allow a slow connect (a cold server waking up). The browser's own connect failure also closes the socket. */
const FIRST_FRAME_MS = 15000;
const DROPPED = "The stream stopped, so this test is skipped.";
const NO_TRACE = "We couldn't see you follow the shape, so this test is skipped.";

type Phase = "intro" | "running" | "notice";

/** Everything the socket handlers mutate, in one ref so stopping and unmounting share one code path. */
type Live = {
  t0: number;
  recording: boolean;
  pointer: PointerSample[];
  run: { stop(): void } | null;
  watchdog: ReturnType<typeof setTimeout> | undefined;
  noticeTimer: ReturnType<typeof setTimeout> | undefined;
  finished: boolean;
};

/** Stops the socket, the recording and every timer. Safe to call repeatedly. */
function stopLive(l: Live) {
  l.recording = false;
  l.run?.stop();
  clearTimeout(l.watchdog);
  clearTimeout(l.noticeTimer);
}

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
  // Until the first frame (a sleeping server can take a while), say so instead of a frozen countdown.
  const [connected, setConnected] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const areaRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const live = useRef<Live>({
    t0: 0,
    recording: false,
    pointer: [],
    run: null,
    watchdog: undefined,
    noticeTimer: undefined,
    finished: false,
  });
  // The latest callbacks, so socket handlers never call a stale onComplete / onSkip.
  const propsRef = useRef({ onComplete, onSkip });
  useEffect(() => {
    propsRef.current = { onComplete, onSkip };
  });

  // Close the socket and clear timers on unmount (the Live object itself never changes).
  useEffect(() => {
    const l = live.current;
    return () => stopLive(l);
  }, []);

  const skip = () => {
    const l = live.current;
    if (l.finished) return;
    l.finished = true;
    stopLive(l);
    propsRef.current.onSkip();
  };

  /** Explain the skip in one line, then move on (the skip button still works meanwhile). */
  const skipWithNotice = (text: string) => {
    const l = live.current;
    stopLive(l);
    setNotice(text);
    setPhase("notice");
    l.noticeTimer = setTimeout(skip, NOTICE_MS);
  };

  /** (Re)starts the inactivity timeout. */
  const armWatchdog = (ms: number) => {
    const l = live.current;
    clearTimeout(l.watchdog);
    l.watchdog = setTimeout(() => skipWithNotice(DROPPED), ms);
  };

  const start = () => {
    const l = live.current;
    if (l.run || l.finished) return; // one stream per session: never a second socket
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d") ?? null;
    const image = ctx?.createImageData(FRAME_SIZE, FRAME_SIZE) ?? null;
    const t0 = performance.now();
    const now = () => performance.now() - t0;
    l.t0 = t0;
    l.pointer = [];
    l.recording = true;
    setPhase("running");
    areaRef.current?.scrollIntoView?.({ block: "nearest", behavior: reducedMotion ? "auto" : "smooth" });

    // Armed before opening, so even a socket that never delivers a frame ends in a skip.
    armWatchdog(FIRST_FRAME_MS);
    let socket: ReturnType<typeof openPursuit>;
    try {
      socket = openPursuit(session, durationMs);
    } catch {
      // e.g. a bad WS URL makes `new WebSocket` throw synchronously: same as a dropped stream.
      l.run = { stop() {} };
      return skipWithNotice(DROPPED);
    }
    let shownSeconds = Math.ceil(durationMs / 1000);
    let connected = false;
    l.run = watchPursuit(socket, now, {
      onFrame(f) {
        armWatchdog(FRAME_GAP_MS);
        if (!connected) {
          connected = true;
          setConnected(true);
        }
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
        stopLive(l); // stops recording: the trace is final from here on
        let features: ReturnType<typeof pursuitFeatures> = null;
        try {
          features = pursuitFeatures(frames, path, l.pointer);
        } catch (err) {
          console.error(err); // never leave the user on a frozen "0 seconds left"
        }
        if (!features) return skipWithNotice(NO_TRACE);
        l.finished = true;
        propsRef.current.onComplete({ features, client_duration_ms: clientDurationMs });
      },
      onDrop: () => skipWithNotice(DROPPED),
    });
  };

  const record = (e: ReactPointerEvent<HTMLCanvasElement>, event: PointerSample["event"]) => {
    const l = live.current;
    // Only the primary pointer: a second finger or a resting palm must not interleave into the trace.
    if (!l.recording || !e.isPrimary) return;
    const p = normalisePointer(e.clientX, e.clientY, e.currentTarget.getBoundingClientRect());
    if (!p) return;
    l.pointer.push({ t: performance.now() - l.t0, x: p.x, y: p.y, type: e.pointerType || "mouse", event });
  };

  return (
    <div className="flex flex-col gap-4">
      {/* PlayFlow already prints the instruction above; this only adds what's new. */}
      <p className="text-[15px] leading-snug text-muted">
        Press Start, then keep following the shape until the time runs out (about {Math.round(durationMs / 1000)}{" "}
        seconds).
      </p>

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
                {connected ? `${secondsLeft} ${secondsLeft === 1 ? "second" : "seconds"} left` : "Connecting…"}
              </p>
              <div className="h-2 w-full bg-rule" aria-hidden="true">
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
