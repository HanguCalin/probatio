"use client";

/**
 * Light & Move (~12 s, phone): the screen shows the server's random, slow colour schedule while the
 * person brings the phone closer to their face and away again. The front camera measures how the skin
 * colour follows the screen and how the face size follows the motion sensor (features.ts).
 *
 * Accessibility (AGENTS.md §8): warning screen first, ≤ 3 colour changes per second and no saturated
 * red (schedule.ts), a gentle cross-fade under reduced motion, skippable throughout. HSL lightness is held but
 * luminance varies with hue: the slow cadence (server ≤ 2/s) is what keeps it from flashing.
 * Privacy (AGENTS.md §7): the camera picture stays on the device; only the three features are posted.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { Pictogram } from "@/components/play/Pictogram";
import { SkipButton } from "../SkipButton";
import { completeFeatures, FEATURE_KEYS, type TestProps } from "../types";
import { createLightMoveRun } from "./run";
import { cssColour, FADE_MS, safeSchedule, testDuration } from "./schedule";
import { loadFaceDetector, type LoadedFaceDetector } from "@/lib/vision/mediapipe";

/** How long a "we'll skip this one" line stays before moving on. */
const FAIL_NOTICE_MS = 2500;

type Phase = "intro" | "preparing" | "running" | "stopped";

export default function LightMoveTest({ params, reducedMotion, onComplete, onSkip }: TestProps<"light_move">) {
  // A missing or malformed schedule gives no steps: Start then shows the notice and skips (run.ts).
  const [durationMs] = useState(() => testDuration(params?.schedule));
  const [steps] = useState(() => safeSchedule(params?.schedule, durationMs));
  const [phase, setPhase] = useState<Phase>("intro");
  const [stepIdx, setStepIdx] = useState(0);
  const [secondsLeft, setSecondsLeft] = useState(Math.ceil(durationMs / 1000));
  const [faceHint, setFaceHint] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement>(null);
  const runRef = useRef<ReturnType<typeof createLightMoveRun> | null>(null);
  const detectorRef = useRef<Promise<LoadedFaceDetector> | null>(null);
  const settled = useRef(false);
  const failTimer = useRef<number | undefined>(undefined);
  const callbacks = useRef({ onComplete, onSkip });
  useEffect(() => {
    callbacks.current = { onComplete, onSkip };
  });

  // Start downloading the face detector while the warning is on screen (the run times the wait out);
  // close it on unmount.
  useEffect(() => {
    const loading = loadFaceDetector();
    loading.catch(() => {}); // reported when the run awaits it
    detectorRef.current = loading;
    return () => {
      runRef.current?.dispose();
      runRef.current = null;
      window.clearTimeout(failTimer.current);
      loading.then(
        (d) => d.detector.close(),
        () => {},
      );
    };
  }, []);

  const skip = useCallback(() => {
    if (settled.current) return;
    settled.current = true;
    runRef.current?.dispose();
    window.clearTimeout(failTimer.current);
    callbacks.current.onSkip();
  }, []);

  const fail = useCallback(
    (message: string) => {
      if (settled.current) return;
      runRef.current?.dispose();
      setNotice(message);
      setPhase("stopped");
      window.clearTimeout(failTimer.current);
      failTimer.current = window.setTimeout(skip, FAIL_NOTICE_MS);
    },
    [skip],
  );

  function start() {
    // iOS Safari: the motion permission call must be the first thing in the tap. It was granted at the
    // access gate, so this resolves at once; we only rely on events actually arriving.
    const dm = window.DeviceMotionEvent as unknown as { requestPermission?: () => Promise<string> } | undefined;
    if (typeof dm?.requestPermission === "function") dm.requestPermission().catch(() => {});

    const video = videoRef.current;
    const detector = detectorRef.current;
    if (!video || !detector || runRef.current || settled.current) return;
    setPhase("preparing");
    const run = createLightMoveRun(
      { steps, durationMs, fadeMs: reducedMotion ? FADE_MS : 0, video, detector },
      {
        onRunning: () => setPhase("running"),
        onStep: setStepIdx,
        onSecondsLeft: setSecondsLeft,
        onFaceHint: setFaceHint,
        onFail: fail,
        onDone: (features, ms) => {
          if (settled.current) return;
          if (!completeFeatures(features, FEATURE_KEYS.light_move)) {
            fail("We couldn't measure this one clearly, so we'll skip it.");
            return;
          }
          settled.current = true;
          callbacks.current.onComplete({ features, client_duration_ms: ms });
        },
      },
    );
    runRef.current = run;
    void run.start();
  }

  const running = phase === "running";
  const colour = steps[stepIdx] ? cssColour(steps[stepIdx].hue) : undefined;

  return (
    <div
      className={running ? "fixed inset-0 z-50 flex flex-col gap-4 overflow-y-auto p-5" : "mt-4 flex flex-col gap-4"}
      style={
        running
          ? { backgroundColor: colour, transition: reducedMotion ? `background-color ${FADE_MS}ms linear` : "none" }
          : undefined
      }
    >
      {(phase === "intro" || phase === "preparing") && (
        <div className="border-2 border-graphite bg-panel px-4 py-3">
          <p className="text-[17px] leading-snug font-semibold">
            The screen will slowly change colour. Hold the phone in front of your face.
          </p>
          <p className="mt-2 text-[15px] leading-snug">
            The colour changes gently, never more than three times a second. If changing colours bother you, skip this
            test. Your camera picture stays on this phone.
          </p>
        </div>
      )}

      {running && (
        <div className="mx-auto w-full max-w-xl border-2 border-graphite bg-panel px-4 py-3">
          <p className="text-[21px] leading-tight font-extrabold">
            Bring the phone closer to your face, then away again, about 2 seconds each way. Keep going.
          </p>
          <p className="mt-2 text-[15px] tabular-nums" aria-hidden="true">
            {secondsLeft} s left
          </p>
          <p className="mt-1 text-[15px]" role="status">
            {faceHint ? "We can't see your face yet: keep it inside the small picture." : ""}
          </p>
        </div>
      )}

      {/* Always mounted, so the stream survives the switch to the full-screen layout. */}
      <video
        ref={videoRef}
        muted
        playsInline
        autoPlay
        aria-label="Your camera picture, only shown on this phone"
        className={
          phase === "preparing" || running
            ? "mx-auto h-32 w-24 -scale-x-100 rounded-[6px] border-2 border-graphite bg-graphite object-cover"
            : "hidden"
        }
      />

      {phase === "preparing" && (
        <p className="text-[17px]" role="status">
          Getting the camera ready…
        </p>
      )}

      {phase === "stopped" && notice && (
        <p className="border-2 border-graphite bg-panel px-4 py-3 text-[17px] leading-snug" role="status">
          {notice}
        </p>
      )}

      {phase === "intro" && (
        <button
          type="button"
          onClick={start}
          className="on-graphite flex min-h-16 w-full items-center justify-between gap-4 rounded-[10px] bg-graphite px-6 py-3 text-left text-[21px] leading-tight font-extrabold text-panel transition-colors duration-150 hover:bg-graphite-hover active:translate-y-px"
        >
          <span>Start</span>
          <Pictogram name="arrow" size={28} className="shrink-0 text-sign" />
        </button>
      )}

      <div className={running ? "mx-auto mt-auto w-full max-w-xl rounded-[10px] bg-panel" : undefined}>
        <SkipButton onSkip={skip} />
      </div>
    </div>
  );
}
