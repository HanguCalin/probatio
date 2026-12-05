"use client";

import { useEffect, useRef, useState } from "react";
import { extractMirrorHandFeatures } from "@/lib/features/mirrorHand.js";
import { Pictogram } from "@/components/play/Pictogram";
import { SkipButton } from "../SkipButton";
import { FEATURE_KEYS, completeFeatures, type TestProps } from "../types";
import {
  PATH_SIZE,
  TOTAL_MS,
  angleAt,
  makeLoop,
  pathData,
  phaseSchedule,
  startDirection,
  stepCursor,
  validAngle,
  type CursorSample,
  type Point,
} from "./mirror";

/**
 * Mirror Hand (~20 s, laptop). The user traces a loop; the displayed cursor follows the hand's
 * movements, rotated by the server's angle in the middle phase only. The user is never told when
 * the phases change. Only the two computed features leave the device.
 */
type Stage = "intro" | "running" | "done";

const MAX_EVENT_PX = 200;

export default function Test({ params, reducedMotion, onComplete, onSkip }: TestProps<"mirror_hand">) {
  const angle = params.angle_deg;
  const [finePointer] = useState(
    () => typeof window.matchMedia !== "function" || window.matchMedia("(any-pointer: fine)").matches,
  );
  const [path] = useState(() => makeLoop());
  const [stage, setStage] = useState<Stage>("intro");
  const [secondsLeft, setSecondsLeft] = useState(TOTAL_MS / 1000);
  const [locked, setLocked] = useState(false);

  const areaRef = useRef<HTMLDivElement>(null);
  const cursorRef = useRef<SVGCircleElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const run = useRef({ t0: 0, pos: { x: 0, y: 0 } as Point, samples: [] as CursorSample[], finished: false });
  // Latest props for the running loop, so a prop change never tears the run down mid-test.
  const callbacks = useRef({ onComplete, onSkip });
  const reduced = useRef(reducedMotion);
  useEffect(() => {
    callbacks.current = { onComplete, onSkip };
    reduced.current = reducedMotion;
  });

  // While running: hand movements → displayed cursor, the time bar, and the end of the test.
  useEffect(() => {
    if (stage !== "running") return;
    const area = areaRef.current;
    if (!area) return;
    const phases = phaseSchedule(angle);
    const r = run.current;
    let scale = PATH_SIZE / (area.clientWidth || PATH_SIZE);
    let lastClient: { x: number; y: number } | null = null;
    let raf = 0;
    let shownSeconds = -1;

    const onMove = (e: PointerEvent) => {
      if (r.finished || e.pointerType === "touch") return;
      let dx: number;
      let dy: number;
      if (document.pointerLockElement === area) {
        dx = e.movementX;
        dy = e.movementY;
        lastClient = null;
      } else {
        // No pointer lock (refused, released with Esc, or headless): use the pointer's own deltas.
        const prev = lastClient;
        lastClient = { x: e.clientX, y: e.clientY };
        if (!prev) return;
        dx = e.clientX - prev.x;
        dy = e.clientY - prev.y;
      }
      if (!Number.isFinite(dx) || !Number.isFinite(dy) || (dx === 0 && dy === 0)) return;
      // Browsers sometimes report one huge jump (as the lock starts or ends, or the pointer re-enters
      // the window): no hand moves that far in one event, so drop it.
      if (Math.abs(dx) > MAX_EVENT_PX || Math.abs(dy) > MAX_EVENT_PX) return;
      const t = performance.now() - r.t0;
      if (t >= TOTAL_MS) return;
      r.pos = stepCursor(r.pos, dx, dy, angleAt(phases, t), scale);
      r.samples.push({ t: Math.round(t * 10) / 10, x: round2(r.pos.x), y: round2(r.pos.y) });
    };

    const onResize = () => {
      scale = PATH_SIZE / (area.clientWidth || PATH_SIZE);
    };
    const onLockChange = () => {
      lastClient = null;
      setLocked(document.pointerLockElement === area);
    };

    const finish = () => {
      if (r.finished) return;
      r.finished = true;
      releaseLock(area);
      const elapsed = Math.round(performance.now() - r.t0);
      const features = extractMirrorHandFeatures({ path, cursor: r.samples, phases });
      setStage("done");
      if (completeFeatures(features, FEATURE_KEYS.mirror_hand)) {
        callbacks.current.onComplete({ features, client_duration_ms: elapsed });
      } else {
        callbacks.current.onSkip();
      }
    };

    const frame = () => {
      const t = performance.now() - r.t0;
      if (t >= TOTAL_MS) return finish();
      const c = cursorRef.current;
      if (c) {
        c.setAttribute("cx", r.pos.x.toFixed(1));
        c.setAttribute("cy", r.pos.y.toFixed(1));
      }
      const left = Math.max(0, TOTAL_MS - t);
      const seconds = Math.ceil(left / 1000);
      if (seconds !== shownSeconds) {
        shownSeconds = seconds;
        setSecondsLeft(seconds);
      }
      // Reduced motion: the bar steps once a second instead of gliding.
      const share = reduced.current ? (seconds * 1000) / TOTAL_MS : left / TOTAL_MS;
      if (barRef.current) barRef.current.style.width = `${(share * 100).toFixed(2)}%`;
      raf = requestAnimationFrame(frame);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("resize", onResize);
    document.addEventListener("pointerlockchange", onLockChange);
    raf = requestAnimationFrame(frame);
    // rAF pauses in a background tab; the timer still ends the test on time.
    const timer = window.setTimeout(finish, Math.max(0, TOTAL_MS - (performance.now() - r.t0)));

    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("resize", onResize);
      document.removeEventListener("pointerlockchange", onLockChange);
      cancelAnimationFrame(raf);
      window.clearTimeout(timer);
      releaseLock(area);
    };
  }, [stage, angle, path]);

  const start = () => {
    const area = areaRef.current;
    if (!area) return;
    run.current = { t0: performance.now(), pos: { ...path[0] }, samples: [{ t: 0, ...path[0] }], finished: false };
    requestLock(area); // must happen inside the click
    area.scrollIntoView?.({ block: "nearest", behavior: reducedMotion ? "auto" : "smooth" });
    setStage("running");
  };

  const skip = () => {
    if (run.current.finished) return;
    run.current.finished = true;
    releaseLock(areaRef.current);
    onSkip();
  };

  if (!finePointer || !validAngle(angle)) {
    return (
      <div className="flex flex-col gap-4">
        <p className="border-2 border-graphite bg-panel px-4 py-3 text-[15px] leading-snug">
          {finePointer
            ? "This test couldn't load its settings. Skip it to go on."
            : "This test needs a mouse or a trackpad. Skip it to go on."}
        </p>
        <SkipButton onSkip={skip} />
      </div>
    );
  }

  const s = path[0];
  const dir = startDirection(path);
  const running = stage === "running";

  return (
    <div className="flex flex-col gap-4">
      {stage === "intro" && (
        <p className="border-2 border-graphite bg-panel px-4 py-3 text-[15px] leading-snug">
          Trace the loop with your cursor, starting at the dot. Keep going until the time runs out; it may feel
          strange.
        </p>
      )}

      <div
        ref={areaRef}
        data-testid="mirror-area"
        onClick={() => {
          // Pointer lock dropped (Esc): a click in the area takes it back.
          if (running && areaRef.current && document.pointerLockElement !== areaRef.current) requestLock(areaRef.current);
        }}
        className={`mx-auto aspect-square w-full max-w-[min(100%,58vh)] border-2 border-graphite bg-panel select-none ${
          running ? "cursor-none" : ""
        }`}
      >
        <svg
          viewBox={`0 0 ${PATH_SIZE} ${PATH_SIZE}`}
          className="block size-full"
          role="img"
          aria-label="A closed loop to trace, with a dot where it starts"
        >
          <defs>
            <marker
              id="mirror-arrowhead"
              viewBox="0 0 10 10"
              refX="5"
              refY="5"
              markerWidth="4"
              markerHeight="4"
              orient="auto"
            >
              <path d="M1 1l7 4-7 4" fill="none" stroke="var(--color-graphite)" strokeWidth={2} strokeLinecap="round" />
            </marker>
          </defs>
          <path
            d={pathData(path)}
            fill="none"
            stroke="var(--color-muted)"
            strokeWidth={4}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
          {!running && (
            <>
              <path
                d={`M${(s.x + dir.x * 13).toFixed(1)} ${(s.y + dir.y * 13).toFixed(1)} l${(dir.x * 14).toFixed(1)} ${(dir.y * 14).toFixed(1)}`}
                stroke="var(--color-graphite)"
                strokeWidth={3}
                strokeLinecap="round"
                markerEnd="url(#mirror-arrowhead)"
              />
              <circle cx={s.x} cy={s.y} r={9} fill="var(--color-graphite)" />
              <circle cx={s.x} cy={s.y} r={4} fill="var(--color-sign)" />
            </>
          )}
          {running && (
            <circle
              ref={cursorRef}
              cx={s.x}
              cy={s.y}
              r={6.5}
              fill="var(--color-sign)"
              stroke="var(--color-graphite)"
              strokeWidth={2.5}
            />
          )}
        </svg>
      </div>

      {running && (
        <div className="flex flex-col gap-2">
          <div
            role="progressbar"
            aria-label="Time left"
            aria-valuemin={0}
            aria-valuemax={TOTAL_MS / 1000}
            aria-valuenow={secondsLeft}
            className="h-4 border-2 border-graphite bg-panel"
          >
            <div ref={barRef} className="h-full w-full bg-graphite" />
          </div>
          <p className="text-[15px] leading-snug text-muted">
            <span className="font-semibold text-graphite tabular-nums">{secondsLeft} s</span> left. Keep tracing.
            {locked && " Press Esc to get your pointer back."}
          </p>
        </div>
      )}

      {stage === "intro" && (
        <button
          type="button"
          onClick={start}
          className="on-graphite flex min-h-16 w-full items-center justify-between gap-4 rounded-[10px] bg-graphite px-6 py-3 text-left text-[21px] leading-tight font-extrabold text-panel transition-colors duration-150 hover:bg-graphite-hover active:translate-y-px"
        >
          <span>Start tracing</span>
          <Pictogram name="arrow" size={28} className="shrink-0 text-sign" />
        </button>
      )}

      {stage === "done" && (
        <p className="text-[17px]" role="status">
          Done.
        </p>
      )}

      <SkipButton onSkip={skip} />
    </div>
  );
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

function requestLock(el: HTMLElement) {
  try {
    // Chromium returns a promise that rejects when the lock is refused; older engines return nothing.
    const p = el.requestPointerLock?.() as unknown;
    if (p instanceof Promise) p.catch(() => {});
  } catch {
    // Refused: the test runs on the pointer's own deltas instead.
  }
}

function releaseLock(el: HTMLElement | null) {
  if (el && document.pointerLockElement === el) document.exitPointerLock();
}
