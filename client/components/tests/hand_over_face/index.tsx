"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pictogram } from "@/components/play/Pictogram";
import { startCamera, startFrameLoop, stopCamera } from "@/lib/vision/camera";
import { closeLandmarkers, loadFaceLandmarker, loadHandLandmarker, withTimeout } from "@/lib/vision/mediapipe";
import { SkipButton } from "../SkipButton";
import { completeFeatures, FEATURE_KEYS, type TestProps, type TestResult } from "../types";
import { CommandPictogram } from "./CommandPictogram";
import { computeFeatures, isCommand, type CommandId, type CommandWindow, type FrameSummary } from "./features";
import { summarizeFrame } from "./summarize";

/**
 * Hand Over Face (PROJECT_PLAN §5): the server picks 2 commands; each is shown for ~3 s while the
 * front camera runs MediaPipe Face + Hand Landmarker locally. Video, images and landmarks never leave
 * the device: only the four features from features.ts reach onComplete.
 * No animation anywhere, so reduced motion needs no special case.
 */

const COMMAND_MS = 3000;
const LOAD_TIMEOUT_MS = 30_000;
/** A camera that opens but never delivers a frame: give up after this long. */
const CAMERA_TIMEOUT_MS = 10_000;
const FIND_FACE_MS = 8000;
const FACE_FRAMES_TO_START = 3;
const FAIL_SHOW_MS = 2500;
/** This many failed frames in a row means the models are broken here (e.g. a bad GPU driver): give up. */
const MAX_FRAME_ERRORS = 30;
/** Fewer analysed frames than this during the commands (~1.5 fps) is too little to score: skip. */
const MIN_COMMAND_FRAMES = 10;

const COPY: Record<CommandId, string> = {
  cover_left_eye_right_hand: "Cover your left eye with your right hand",
  touch_nose: "Touch your nose",
  turn_head_left_right: "Turn your head left, then right",
  show_three_fingers: "Show three fingers",
};

const FAIL = {
  camera: "We couldn't open the camera, so we'll skip this one.",
  cameraLost: "The camera stopped, so we'll skip this one.",
  models: "This check couldn't load on this connection, so we'll skip it.",
  noFace: "We couldn't see a face, so we'll skip this one.",
  noCommands: "This check isn't available right now, so we'll skip it.",
} as const;

type Phase = "intro" | "preparing" | "finding" | "running" | "failed";

type Run = { aborted: boolean; stream: MediaStream | null; stopLoop: (() => void) | null; timer: number };

const loadLandmarkers = () => Promise.all([loadFaceLandmarker(), loadHandLandmarker()]);
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export default function HandOverFace({ params, device, onComplete, onSkip }: TestProps<"hand_over_face">) {
  // Defensive: a malformed plan (missing or non-array commands) must still render the skip button.
  const raw = params?.commands;
  const commands = useMemo(() => (Array.isArray(raw) ? raw : []).filter(isCommand), [raw]);
  const [phase, setPhase] = useState<Phase>("intro");
  const [current, setCurrent] = useState(0);
  const [secondsLeft, setSecondsLeft] = useState(COMMAND_MS / 1000);
  const [failure, setFailure] = useState("");
  const videoRef = useRef<HTMLVideoElement>(null);
  const runRef = useRef<Run | null>(null);
  const settled = useRef(false);
  const callbacks = useRef({ onComplete, onSkip });
  useEffect(() => {
    callbacks.current = { onComplete, onSkip };
  });

  /** Camera off, frame loop stopped, timers cleared, landmarkers closed. Idempotent. */
  const teardown = useCallback(() => {
    const r = runRef.current;
    if (r) {
      r.aborted = true;
      r.stopLoop?.();
      r.stopLoop = null;
      window.clearTimeout(r.timer);
      stopCamera(r.stream, videoRef.current);
      r.stream = null;
    }
    closeLandmarkers();
  }, []);

  /** Ends the test exactly once: a result → onComplete, null → onSkip. */
  const settle = useCallback(
    (result: TestResult | null) => {
      if (settled.current) return;
      settled.current = true;
      teardown();
      if (result) callbacks.current.onComplete(result);
      else callbacks.current.onSkip();
    },
    [teardown],
  );

  // Preload the models while the intro is read (slow venue Wi-Fi); release everything on unmount.
  useEffect(() => {
    loadLandmarkers().catch(() => {}); // a failure is reported once the user starts
    return teardown;
  }, [teardown]);

  // No command this client knows (malformed plan or contract drift): a notice, then skip.
  useEffect(() => {
    if (commands.length > 0) return;
    const id = window.setTimeout(() => settle(null), FAIL_SHOW_MS);
    return () => window.clearTimeout(id);
  }, [commands.length, settle]);

  /** Friendly line for a moment, then skip (never a block). */
  const fail = useCallback(
    (message: string) => {
      const r = runRef.current;
      teardown();
      setFailure(message);
      setPhase("failed");
      if (r) r.timer = window.setTimeout(() => settle(null), FAIL_SHOW_MS);
    },
    [teardown, settle],
  );

  async function start() {
    const video = videoRef.current;
    if (!video || runRef.current) return;
    const r: Run = { aborted: false, stream: null, stopLoop: null, timer: 0 };
    runRef.current = r;
    setPhase("preparing");

    const models = withTimeout(loadLandmarkers(), LOAD_TIMEOUT_MS);
    models.catch(() => {}); // handled below; avoids an unhandled rejection if the camera fails first
    const camera = startCamera(video, "user");
    try {
      const stream = await withTimeout(camera, CAMERA_TIMEOUT_MS);
      if (r.aborted) return stopCamera(stream, video);
      r.stream = stream;
      // The camera can drop mid-test (unplugged, taken by another app): skip rather than score the silence.
      stream.getVideoTracks()[0]?.addEventListener("ended", () => {
        if (!r.aborted) fail(FAIL.cameraLost);
      });
    } catch {
      camera.then((late) => stopCamera(late, video), () => {}); // a stream that shows up after the timeout
      if (!r.aborted) fail(FAIL.camera);
      return;
    }
    let face, hand;
    try {
      [face, hand] = await models;
    } catch (err) {
      console.error(err);
      if (!r.aborted) fail(FAIL.models);
      return;
    }
    if (r.aborted) return;

    // Wait for a face before the first command (also gives landmark_glitch its uncovered baseline).
    setPhase("finding");
    const frames: FrameSummary[] = [];
    const t0 = performance.now();
    let lastTs = 0;
    let faceFrames = 0;
    let frameErrors = 0;
    let faceFound = () => {};
    const found = new Promise<boolean>((resolve) => {
      faceFound = () => resolve(true);
      r.timer = window.setTimeout(() => resolve(false), FIND_FACE_MS); // cleared by teardown
    });
    r.stopLoop = startFrameLoop(video, (now) => {
      const ts = Math.max(now, lastTs + 1); // MediaPipe needs strictly increasing timestamps
      lastTs = ts;
      try {
        const s = summarizeFrame(now - t0, face.detectForVideo(video, ts), hand.detectForVideo(video, ts));
        frames.push(s);
        frameErrors = 0;
        if (s.face && ++faceFrames >= FACE_FRAMES_TO_START) faceFound();
      } catch (err) {
        // One bad frame is not worth ending the test for; a run of them is.
        if (++frameErrors === MAX_FRAME_ERRORS && !r.aborted) {
          console.error(err);
          fail(FAIL.models);
        }
      }
    });
    const sawFace = await found;
    if (r.aborted) return;
    if (!sawFace) return fail(FAIL.noFace);

    setPhase("running");
    const windows: CommandWindow[] = [];
    const runStart = performance.now();
    for (let i = 0; i < commands.length; i++) {
      setCurrent(i);
      const w: CommandWindow = { command: commands[i], t0: performance.now() - t0, t1: 0 };
      windows.push(w);
      for (let s = COMMAND_MS / 1000; s >= 1; s--) {
        setSecondsLeft(s);
        await sleep(1000);
        if (r.aborted) return;
      }
      w.t1 = performance.now() - t0;
    }
    r.stopLoop?.();
    r.stopLoop = null;

    // No face at all while the commands ran (looked away, covered the lens), or too few frames analysed:
    // nothing fair to score, so skip.
    const during = frames.filter((f) => f.t > windows[0].t0);
    const faceDuringCommands = during.length >= MIN_COMMAND_FRAMES && during.some((f) => f.face);
    const features = computeFeatures(frames, windows);
    if (process.env.NODE_ENV !== "production") console.info("hand_over_face features", features); // real-camera checks
    const ok = faceDuringCommands && completeFeatures(features, FEATURE_KEYS.hand_over_face);
    settle(ok ? { features, client_duration_ms: Math.round(performance.now() - runStart) } : null);
  }

  const command = commands[current];
  const live = phase === "preparing" || phase === "finding" || phase === "running";
  const status =
    commands.length === 0
      ? FAIL.noCommands
      : phase === "preparing"
      ? "Getting the camera ready. This can take a few seconds on slow Wi-Fi."
      : phase === "finding"
        ? "Look at the camera so your whole face is in view."
        : phase === "failed"
          ? failure
          : "";
  const notice = commands.length === 0 || phase === "failed";

  return (
    <div className="flex flex-col gap-4">
      {phase === "intro" && commands.length > 0 && (
        <div className="border-2 border-graphite bg-panel px-4 py-3 text-[16px] leading-snug">
          <p>Each instruction stays up for {COMMAND_MS / 1000} seconds. Keep your face where the camera can see it.</p>
          <p className="mt-2 flex items-center gap-2 text-[15px] text-muted">
            <Pictogram name="lock" size={18} className="shrink-0" />
            The video stays on this {device}. Only a few measurements are sent.
          </p>
        </div>
      )}

      {/* Always mounted, so screen readers announce each new line (and each instruction). */}
      <div role="status">
        {status && (
          <p className={notice ? "border-2 border-graphite bg-panel px-4 py-3 text-[16px] leading-snug" : "text-[17px]"}>
            {status}
          </p>
        )}
        {phase === "running" && command && <p className="sr-only">{COPY[command]}</p>}
      </div>

      {phase === "running" && command && (
        <div className="flex items-center gap-4 border-2 border-graphite bg-panel px-4 py-3" aria-hidden="true">
          <div className="flex size-16 shrink-0 items-center justify-center rounded-[8px] bg-graphite text-sign">
            <CommandPictogram command={command} size={40} />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[14px] font-semibold text-muted tabular-nums">
              Instruction {current + 1} of {commands.length}
            </p>
            <p className="text-[28px] leading-tight font-extrabold">
              {COPY[command]}
            </p>
          </div>
          <div className="flex size-12 shrink-0 items-center justify-center rounded-[6px] bg-graphite text-[26px] font-extrabold text-sign tabular-nums">
            {secondsLeft}
          </div>
        </div>
      )}

      {/* Always mounted so Start can attach the stream. Mirrored for a selfie view; the maths uses the true frame. */}
      <figure className={live ? "w-full max-w-sm self-center" : "hidden"}>
        <video
          ref={videoRef}
          muted
          playsInline
          className="aspect-[4/3] w-full -scale-x-100 border-2 border-graphite bg-graphite object-cover"
          aria-label="Your camera, mirrored"
        />
        <figcaption className="mt-1 text-[15px] text-muted">Mirror view. It never leaves this {device}.</figcaption>
      </figure>

      {phase === "intro" && commands.length > 0 && (
        <button
          type="button"
          onClick={start}
          className="on-graphite flex min-h-16 w-full items-center justify-between gap-4 rounded-[10px] bg-graphite px-6 py-3 text-left text-[21px] leading-tight font-extrabold text-panel transition-colors duration-150 hover:bg-graphite-hover active:translate-y-px"
        >
          <span>Start</span>
          <Pictogram name="arrow" size={28} className="shrink-0 text-sign" />
        </button>
      )}

      <SkipButton onSkip={() => settle(null)} />
    </div>
  );
}
